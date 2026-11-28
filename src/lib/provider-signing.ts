import { createHash, randomBytes } from "node:crypto";

import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import { join } from "node:path";

import {
  AUTOFIRMA_SCRIPT_PATH,
  autoFirmaCertificateFingerprint,
  isAutoFirmaDesktop,
  parseAutoFirmaSelectedCertificate,
} from "./autofirma.ts";
import { t } from "./i18n.ts";
import {
  allowMixedSigningWrites,
  mixedSigningHasChoice,
  type MixedSigningAccountSession,
} from "./mixed-signing.ts";
import {
  getDb,
  queryOne,
  withTransaction,
  type DbExecutor,
  type DbPool,
} from "./db/connection.ts";
import {
  assertMixedCertificateConfiguration,
  assertMixedCustomerCertificate,
  verifyMixedRecipientCertificate,
  assertMixedRecipientPreselection,
  readMixedProviderSpanishId,
  type VerifiedMixedRecipient,
} from "./services/mixed-certificate-policy.ts";
import { FnmtRevocationUnavailableError } from "./services/fnmt-revocation.ts";
import { parseCertificate } from "./services/pdf-ltv.ts";
import { signingSubmissionSchema } from "./schemas/field.ts";
import { findSignatures, fillSignature } from "./services/pdf-incremental.ts";
import {
  prepareRevisionZero,
  prepareSignerRevision,
} from "./services/pdf-revision.ts";
import { requestDocumentTimestamp, sha256Hex } from "./services/pdf-seal.ts";
import {
  decryptPrivateKey,
  encryptPrivateKey,
  secretKeyFor,
} from "./services/seal-identity.ts";
import {
  addSignatureTimestamp,
  certificateMatchesName,
  checkSignerSignature,
  SignerSignatureError,
  type SignatureLevel,
} from "./services/signer-cms.ts";
import {
  signingProviderById,
  SigningProviderError,
  type ProviderData,
} from "./services/signing-providers.ts";
import {
  createStorageService,
  type StorageService,
} from "./services/storage.ts";
import { buildSignerRevisionKey } from "./services/storage-keys.ts";
import type { SignerCheckMethod } from "./signer-checks.ts";
import {
  assertMixedFirstSignerAccount,
  getVerifiedMixedSigningBase,
  lockMixedSigningBase,
  prepareSignerSubmission,
  submitSigningForToken,
  SigningMutationError,
  type SigningRequestMeta,
} from "./signing.ts";
import { readEnv, resolveAppUrl, type EnvSource } from "./utils/env.ts";

// Signing with a certificate in the signer's own name (eIDAS AdES or QES).
//
// 1. start: the signer fills in their fields as usual and presses Continue.
//    Their submission is checked as a submit would be, their revision of the
//    PDF is prepared on top of the last one (see pdf-revision.ts), and the
//    provider is given its hash. The signer goes to the provider.
// 2. resume: the provider sends the signer back here. Its signature is
//    checked against the revision's hash (signer-cms.ts), put into the
//    revision, and the submission is saved with that revision, exactly as a
//    submit saves it. The last signer's revision becomes the signed PDF.
//
// The session keeps what the signer submitted, their signing link and the
// provider's working state, encrypted, for at most SESSION_SECONDS.

const SESSION_SECONDS = 30 * 60;
const SECRET_CONTEXT = "signudoc/provider-session/v1";

export const PROVIDER_RETURN_PATH = "/api/signing/provider/return";

type SessionSecret = {
  mixedAccount?: MixedSigningAccountSession;
  selectedCertificateSha256?: string;
  providerData: ProviderData;
  submission: unknown;
  token: string;
};

type SessionRow = {
  baseSha256: string | null;
  contentDigest: string;
  envelopeId: string;
  expiresAt: number;
  id: string;
  level: SignatureLevel;
  provider: string;
  revisionKey: string;
  secretData: string;
  /** The name the document was sent to this signer under. */
  signerName: string;
  signerId: string;
  mixedSigning: boolean;
  state: "completed" | "failed" | "pending" | "signing";
  submittedAt: number;
};

/** Why a signer is sent back to the signing page, as the page shows it. */
export type ProviderSigningProblem =
  "cancelled" | "expired" | "failed" | "name";

export class ProviderSigningError extends Error {
  readonly problem: ProviderSigningProblem;
  readonly token: string | null;

  constructor(
    message: string,
    problem: ProviderSigningProblem,
    token: string | null,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "ProviderSigningError";
    this.problem = problem;
    this.token = token;
  }
}

function sealSecret(secret: SessionSecret, env: EnvSource): string {
  return encryptPrivateKey(
    JSON.stringify(secret),
    secretKeyFor(SECRET_CONTEXT, env),
  );
}

function openSecret(value: string, env: EnvSource): SessionSecret | null {
  const json = decryptPrivateKey(value, secretKeyFor(SECRET_CONTEXT, env));

  return json ? (JSON.parse(json) as SessionSecret) : null;
}

function returnUrlFor(env: EnvSource): string {
  const appUrl = resolveAppUrl(env);

  if (!appUrl) {
    throw new SigningMutationError(
      "Signing with a provider needs the install's public address (APP_URL).",
      503,
    );
  }

  return new URL(PROVIDER_RETURN_PATH, appUrl).toString();
}

function signatureFieldName(name: string, index: number): string {
  // Dots separate the parts of a field's name in a PDF form.
  return `Signature ${String(index + 1)} - ${name.replace(/\./g, " ").slice(0, 80)}`;
}

/**
 * Prepares the signer's revision and sends them to the provider. Returns
 * where to send the signer's browser.
 */
export async function startProviderSigning(
  token: string,
  input: unknown,
  {
    authenticatedAccountFor,
    database = getDb(),
    env = process.env,
    language = null,
    browserHeaders,
    selectedCertificate,
    storageService = createStorageService(),
    verifiedMethods = [],
  }: {
    authenticatedAccountFor?: () => Promise<MixedSigningAccountSession | null>;
    database?: DbPool;
    env?: EnvSource;
    language?: string | null;
    /** Provided by the web start route; not an identity check. */
    browserHeaders?: Headers;
    selectedCertificate?: unknown;
    storageService?: StorageService;
    verifiedMethods?: readonly SignerCheckMethod[];
  } = {},
): Promise<{ redirectUrl: string }> {
  const prepared = await prepareSignerSubmission(token, input, {
    database,
    verifiedMethods,
  });
  const { context, submittedAt } = prepared;
  const mixedAccount =
    context.mixedSigning?.role === "provider"
      ? ((await authenticatedAccountFor?.()) ?? null)
      : null;
  await assertMixedFirstSignerAccount(context, mixedAccount, database, env);
  const level = context.envelope.signatureLevel as SignatureLevel;
  const provider = signingProviderById(
    context.envelope.signatureProvider ?? "",
    env,
  );

  if (!provider) {
    throw new SigningMutationError(
      "The signing provider this document was sent with is not set up any more. Ask the sender to send it again.",
      503,
    );
  }

  if (
    context.mixedSigning &&
    (provider.id !== "autofirma" ||
      level !== "advanced" ||
      (context.mixedSigning.role === "provider" &&
        autoFirmaCertificateFingerprint(env) !==
          context.mixedSigning.policy.providerCertificateSha256))
  ) {
    throw new SigningMutationError(
      "El certificado autorizado para el primer firmante ya no está disponible.",
      409,
    );
  }

  const locale = context.signer.language ?? (language === "es" ? "es" : "en");
  if (provider.id === "autofirma" && browserHeaders) {
    if (
      !isAutoFirmaDesktop(
        browserHeaders.get("user-agent") ?? "",
        browserHeaders.get("sec-ch-ua-mobile") === "?1",
      )
    ) {
      throw new SigningMutationError(
        t(locale, "autofirma.compatibleDevice"),
        400,
      );
    }
    const scriptPath = join(process.cwd(), "public", AUTOFIRMA_SCRIPT_PATH);
    const script = await stat(scriptPath).catch(() => null);
    if (
      !script?.isFile() ||
      script.size === 0 ||
      !(await access(scriptPath, constants.R_OK).then(
        () => true,
        () => false,
      ))
    ) {
      throw new SigningMutationError(t(locale, "autofirma.notReady"), 503);
    }
  }
  const mixed = context.mixedSigning;
  let selectedCertificateSha256: string | undefined;
  if (mixed?.policy.version === 4 && mixed.role === "customer") {
    const der = parseAutoFirmaSelectedCertificate(selectedCertificate);
    if (!der)
      throw new SigningMutationError(t(locale, "mixed.preselectFailed"), 400);
    try {
      const certificate = parseCertificate(der);
      if (!der.equals(certificate.der)) throw new Error();
      const commitment = mixed.policy.customerIdentityCommitment;
      if (!commitment) throw new Error();
      await assertMixedRecipientPreselection(
        certificate,
        {
          commitment,
          excludedFingerprint: mixed.policy.providerCertificateSha256,
          scope: {
            envelopeId: context.envelope.id,
            signerId: mixed.policy.customerSignerId,
          },
        },
        env,
      );
      selectedCertificateSha256 = certificate.fingerprint;
    } catch (error) {
      if (error instanceof FnmtRevocationUnavailableError) {
        throw new SigningMutationError(
          t(locale, "mixed.fnmtCoverageUnavailable"),
          503,
        );
      }
      throw new SigningMutationError(t(locale, "mixed.preselectRejected"), 422);
    }
  } else if (mixed?.policy.version === 4) {
    try {
      await readMixedProviderSpanishId(
        mixed.policy.providerCertificateSha256,
        env,
      );
      selectedCertificateSha256 = mixed.policy.providerCertificateSha256;
    } catch {
      throw new SigningMutationError(
        t(locale, "mixed.fnmtCoverageUnavailable"),
        503,
      );
    }
  } else if (mixedSigningHasChoice(mixed?.policy)) {
    try {
      await assertMixedCertificateConfiguration(env);
    } catch {
      throw new SigningMutationError(t(locale, "autofirma.notReady"), 503);
    }
  }

  const returnUrl = returnUrlFor(env);
  let base: Uint8Array;

  if (context.mixedSigning) {
    const object = await getVerifiedMixedSigningBase(context, storageService);
    base =
      context.mixedSigning.role === "provider"
        ? await prepareRevisionZero(object.body)
        : object.body;
  } else if (context.envelope.revisionKey) {
    base = (await storageService.getObject(context.envelope.revisionKey)).body;

    if (sha256Hex(base) !== context.envelope.revisionSha256) {
      throw new SigningMutationError(
        "The signed document stored for this envelope has changed. Ask the sender for help.",
        500,
      );
    }
  } else {
    const source = (
      await storageService.getObject(context.envelope.sourcePdfKey)
    ).body;

    if (sha256Hex(source) !== context.envelope.sourcePdfHash) {
      throw new SigningMutationError(
        "The stored document no longer matches the one that was sent for signing.",
        500,
      );
    }

    base = await prepareRevisionZero(source);
  }

  const signer = context.signer;
  const revision = await prepareSignerRevision(base, {
    fields: prepared.signerFields,
    images: prepared.images,
    pages: context.pages,
    signature: {
      fieldName: signatureFieldName(signer.name, prepared.signerIndex),
      name: signer.name,
      reason:
        level === "qualified"
          ? "Qualified electronic signature"
          : "Advanced electronic signature",
      signingTime: new Date(submittedAt * 1000),
    },
  });
  const sessionId = randomBytes(24).toString("base64url");
  const revisionKey = buildSignerRevisionKey({
    envelopeId: context.envelope.id,
    sessionId,
    sourcePdfKey: context.envelope.sourcePdfKey,
    userId: context.envelope.userId,
  });

  await storageService.putObject({
    body: revision.bytes,
    contentType: "application/pdf",
    key: revisionKey,
  });

  const providerId = provider.id;
  let step: Awaited<ReturnType<typeof provider.start>>;

  try {
    step = await provider.start({
      contentDigest: revision.digest,
      documentName: context.envelope.title,
      language,
      level,
      returnUrl,
      signer: { email: signer.email, name: signer.name },
      state: sessionId,
    });
  } catch (error) {
    await storageService.deleteObject(revisionKey).catch(() => undefined);
    if (context.mixedSigning)
      console.error("[signing] Mixed certificate start failed.");
    else console.error(`[signing] ${provider.name} refused to start:`, error);
    throw new SigningMutationError(
      `${provider.name} could not start the signature. Try again in a moment.`,
      502,
    );
  }

  async function saveSession(tx: DbExecutor) {
    const now = Math.floor(Date.now() / 1000);
    const earlier = await tx.query<{ revisionKey: string }>(
      `
      UPDATE provider_signing_sessions
      SET state = 'failed', secret_data = ''
      WHERE signer_id = $1 AND state = 'pending'
      RETURNING revision_key AS "revisionKey"
    `,
      [signer.id],
    );

    if (
      context.mixedSigning &&
      (await queryOne(
        tx,
        `SELECT id FROM provider_signing_sessions
      WHERE signer_id = $1 AND state = 'signing' AND expires_at >= $2 LIMIT 1`,
        [signer.id, now],
      ))
    ) {
      throw new SigningMutationError(
        "Ya hay una firma con certificado en curso.",
        409,
      );
    }

    await tx.query(
      `
      INSERT INTO provider_signing_sessions (
        id, envelope_id, signer_id, provider, level, state, base_sha256,
        revision_key, content_digest, secret_data, submitted_at, created_at,
        expires_at
      )
      VALUES ($1, $2, $3, $4, $5, 'pending', $6, $7, $8, $9, $10, $11, $12)
    `,
      [
        sessionId,
        context.envelope.id,
        signer.id,
        providerId,
        level,
        context.envelope.revisionSha256 ?? null,
        revisionKey,
        revision.digest.toString("hex"),
        sealSecret(
          {
            providerData: step.data,
            submission:
              mixed?.policy.version === 4
                ? signingSubmissionSchema.parse(input)
                : input,
            token,
            ...(selectedCertificateSha256 ? { selectedCertificateSha256 } : {}),
            ...(mixedAccount ? { mixedAccount } : {}),
          },
          env,
        ),
        submittedAt,
        now,
        now + SESSION_SECONDS,
      ],
    );
    return earlier;
  }

  let earlier;
  try {
    earlier = context.mixedSigning
      ? await withTransaction(async (tx) => {
          await lockMixedSigningBase(tx, token, context, storageService);
          await assertMixedFirstSignerAccount(
            context,
            mixedAccount,
            tx,
            env,
            true,
          );
          await allowMixedSigningWrites(
            tx,
            context.mixedSigning!.policy.version,
          );
          // Commit the choice and session together, after server preflight.
          // After handoff, failure, cancellation and expiry never undo it.
          if (mixedSigningHasChoice(context.mixedSigning!.policy)) {
            await tx.query(
              `UPDATE signers SET mixed_certificate_selected = true WHERE id = $1`,
              [signer.id],
            );
          }
          return saveSession(tx);
        }, database)
      : await saveSession(database);
  } catch (error) {
    await storageService.deleteObject(revisionKey).catch(() => undefined);
    throw error;
  }

  // Only one trip to the provider at a time: an earlier one, in another tab,
  // can no longer finish.
  for (const row of earlier.rows) {
    await storageService.deleteObject(row.revisionKey).catch(() => undefined);
  }

  if (mixedSigningHasChoice(context.mixedSigning?.policy)) {
    const url = new URL(step.redirectUrl);
    url.searchParams.set("lang", context.signer.language ?? "en");
    if (selectedCertificateSha256) {
      const fragment = new URLSearchParams(url.hash.slice(1));
      fragment.set("pin", selectedCertificateSha256);
      url.hash = fragment.toString();
    }
    return { redirectUrl: url.toString() };
  }
  return { redirectUrl: step.redirectUrl };
}

/** A signature by a certificate in someone else's name. */
class SignerNameError extends SignerSignatureError {
  constructor(message: string) {
    super(message);
    this.name = "SignerNameError";
  }
}

function alreadyClaimed(token: string): ProviderSigningError {
  return new ProviderSigningError(
    "This signing session is already being completed.",
    "expired",
    token,
  );
}

/**
 * Ends a session that will not finish, if it is still in the state the
 * caller saw (`signing` only for the return that claimed it), and deletes
 * its revision and its secrets.
 */
async function failSession(
  session: SessionRow,
  database: DbPool,
  storageService: StorageService,
  from: "pending" | "signing",
) {
  const failed = await database.query(
    `
      UPDATE provider_signing_sessions
      SET state = 'failed', secret_data = ''
      WHERE id = $1 AND state = $2
    `,
    [session.id, from],
  );

  if (failed.rowCount === 1) {
    await storageService
      .deleteObject(session.revisionKey)
      .catch(() => undefined);
  }
}

function signedContentDigest(bytes: Uint8Array): Buffer {
  const signature = findSignatures(bytes).at(-1)!;
  const [, firstLength, restStart, restLength] = signature.byteRange;

  return createHash("sha256")
    .update(bytes.subarray(0, firstLength))
    .update(bytes.subarray(restStart, restStart + restLength))
    .digest();
}

/**
 * The signer is back from the provider. Either they are sent on to its next
 * step, or the signature is checked and the submission saved. Returns where
 * to send the signer's browser.
 */
export async function resumeProviderSigning(
  sessionId: string,
  query: URLSearchParams,
  {
    authenticatedAccountFor,
    database = getDb(),
    env = process.env,
    localCms,
    requestMeta = {},
    storageService = createStorageService(),
    verifiedMethodsFor,
  }: {
    authenticatedAccountFor?: () => Promise<MixedSigningAccountSession | null>;
    database?: DbPool;
    env?: EnvSource;
    localCms?: Buffer;
    requestMeta?: SigningRequestMeta;
    storageService?: StorageService;
    /** The signer checks this browser has passed for the signing link. */
    verifiedMethodsFor: (token: string) => readonly SignerCheckMethod[];
  },
): Promise<{ redirectPath: string } | { redirectUrl: string }> {
  const session = await queryOne<SessionRow>(
    database,
    `
      SELECT
        sessions.id,
        sessions.envelope_id AS "envelopeId",
        sessions.provider,
        sessions.level,
        sessions.state,
        sessions.base_sha256 AS "baseSha256",
        sessions.revision_key AS "revisionKey",
        sessions.content_digest AS "contentDigest",
        sessions.secret_data AS "secretData",
        sessions.submitted_at AS "submittedAt",
        sessions.expires_at AS "expiresAt",
        signers.name AS "signerName",
        sessions.signer_id AS "signerId",
        envelopes.mixed_signing_policy IS NOT NULL AS "mixedSigning"
      FROM provider_signing_sessions AS sessions
      JOIN signers ON signers.id = sessions.signer_id AND signers.envelope_id = sessions.envelope_id
      JOIN envelopes ON envelopes.id = sessions.envelope_id
      WHERE sessions.id = $1
    `,
    [sessionId],
  );
  // The local POST and remote redirects must not claim each other's sessions.
  const secret =
    session && (session.provider === "autofirma") === Boolean(localCms)
      ? openSecret(session.secretData, env)
      : null;

  if (!session || !secret) {
    throw new ProviderSigningError(
      "This signing session is not known here.",
      "expired",
      null,
    );
  }

  // Another return for this session (a reload, or the provider calling back
  // twice) is finishing it. Leave it to finish: failing the session here
  // would delete the revision it is saving.
  if (session.state === "signing" || session.state === "completed") {
    throw alreadyClaimed(secret.token);
  }

  if (
    session.state !== "pending" ||
    session.expiresAt < Math.floor(Date.now() / 1000)
  ) {
    await failSession(session, database, storageService, "pending");
    throw new ProviderSigningError(
      "This signing session has ended.",
      "expired",
      secret.token,
    );
  }

  let mixedAccount: MixedSigningAccountSession | null = null;
  if (session.mixedSigning && secret.mixedAccount) {
    mixedAccount = (await authenticatedAccountFor?.()) ?? null;
    if (
      !mixedAccount ||
      mixedAccount.userId !== secret.mixedAccount.userId ||
      mixedAccount.sessionId !== secret.mixedAccount.sessionId
    ) {
      // Someone with the challenge but not the initiating session cannot consume it.
      throw new ProviderSigningError(
        "La sesión no puede continuar.",
        "failed",
        null,
      );
    }
  }

  // Each return claims the session before the provider is asked anything,
  // so the provider's one-time code is used once, and only the return that
  // claimed the session can fail it. A return that loses the claim stops
  // here and changes nothing.
  const claimed = await database.query(
    `
      UPDATE provider_signing_sessions
      SET state = 'signing'
      WHERE id = $1 AND state = 'pending' AND expires_at >= $2
    `,
    [session.id, Math.floor(Date.now() / 1000)],
  );

  if (claimed.rowCount !== 1) {
    throw alreadyClaimed(secret.token);
  }

  const provider = signingProviderById(session.provider, env);

  if (!provider) {
    await failSession(session, database, storageService, "signing");
    throw new ProviderSigningError(
      "The signing provider is not set up any more.",
      "failed",
      secret.token,
    );
  }

  const contentDigest = Buffer.from(session.contentDigest, "hex");
  let step;
  let mixed: Awaited<
    ReturnType<typeof prepareSignerSubmission>
  >["context"]["mixedSigning"] = null;

  try {
    if (session.mixedSigning) {
      const { context } = await prepareSignerSubmission(
        secret.token,
        secret.submission,
        {
          database,
          submittedAt: session.submittedAt,
          verifiedMethods: verifiedMethodsFor(secret.token),
        },
      );
      mixed = context.mixedSigning;
      await assertMixedFirstSignerAccount(context, mixedAccount, database, env);
      if (
        !mixed ||
        session.envelopeId !== context.envelope.id ||
        session.signerId !== context.signer.id ||
        session.provider !== "autofirma" ||
        session.level !== "advanced" ||
        session.baseSha256 !== (context.envelope.revisionSha256 ?? null)
      ) {
        throw new SigningMutationError(
          "La sesión no coincide con el firmante o la revisión vigente.",
          409,
        );
      }
    }
    step = await provider.resume({
      contentDigest,
      data: secret.providerData,
      localCms,
      query,
      returnUrl: returnUrlFor(env),
      state: session.id,
    });
  } catch (error) {
    await failSession(session, database, storageService, "signing");
    if (session.mixedSigning) {
      console.warn("[signing] Mixed certificate return refused.");
      throw new ProviderSigningError(
        "No se pudo completar la firma con certificado.",
        "failed",
        secret.token,
      );
    }
    console.error(`[signing] ${provider.name} did not sign:`, error);
    throw new ProviderSigningError(
      error instanceof SigningProviderError ? error.message : "Signing failed.",
      query.get("error") || /cancel/i.test(String(error))
        ? "cancelled"
        : "failed",
      secret.token,
      { cause: error },
    );
  }

  if (step.kind === "redirect") {
    // On to the provider's next step; the session waits for the next return.
    await database.query(
      `
        UPDATE provider_signing_sessions
        SET secret_data = $1, state = 'pending'
        WHERE id = $2 AND state = 'signing'
      `,
      [sealSecret({ ...secret, providerData: step.data }, env), session.id],
    );

    return { redirectUrl: step.redirectUrl };
  }

  try {
    const checked = checkSignerSignature(step.cms, contentDigest, {
      level: session.level,
    });

    const certificateSha256 = sha256Hex(checked.certificate.der);
    const pilotPin = autoFirmaCertificateFingerprint(env);
    const identityCommitment =
      mixed?.role === "customer" && mixed.policy.version === 4
        ? mixed.policy.customerIdentityCommitment
        : undefined;
    let verifiedRecipient: VerifiedMixedRecipient | undefined;
    if (
      mixed?.policy.version === 4 &&
      certificateSha256 !== secret.selectedCertificateSha256
    ) {
      throw new SignerSignatureError(
        "The signature did not use this session's selected certificate.",
      );
    }
    if (mixed && identityCommitment) {
      verifiedRecipient = await verifyMixedRecipientCertificate(
        checked.certificate,
        {
          commitment: identityCommitment,
          excludedFingerprint: mixed.policy.providerCertificateSha256,
          scope: { envelopeId: session.envelopeId, signerId: session.signerId },
        },
        env,
      );
    } else if (mixed) {
      const boundFingerprint =
        mixed.role === "provider"
          ? mixed.policy.providerCertificateSha256
          : mixed.policy.customerCertificateSha256;
      if (!boundFingerprint)
        throw new SignerSignatureError(
          "No hay certificado vinculado a este firmante.",
        );
      await assertMixedCustomerCertificate(
        checked.certificate,
        {
          certificateSha256: boundFingerprint,
          identityProfile: mixed.policy.version === 4,
        },
        env,
      );
    } else if (provider.id === "autofirma" && certificateSha256 !== pilotPin) {
      throw new SignerSignatureError(
        "The signature was not made with the certificate approved for the AutoFirma pilot.",
      );
    }

    // The signature has to be the invited signer's own: a signing link
    // passed to someone else does not let them sign in their name.
    if (
      !identityCommitment &&
      !certificateMatchesName(checked.certificate, session.signerName)
    ) {
      throw new SignerNameError(
        `The certificate is in the name of ${checked.subject}, not ${session.signerName}, who this document was sent to.`,
      );
    }
    const timestampUrl = readEnv(env, "SEAL_TIMESTAMP_URL");
    let cms = step.cms;
    let timestamped = checked.timestamped;

    // A signature timestamp (PAdES B-T) proves when the signer signed. The
    // provider usually adds one; when it did not, the install's own
    // time-stamping service can.
    if (!timestamped && timestampUrl) {
      try {
        cms = await addSignatureTimestamp(cms, (imprint) =>
          requestDocumentTimestamp(imprint, timestampUrl),
        );
        timestamped = true;
      } catch (error) {
        if (mixed)
          console.warn("[signing] Mixed signature timestamp unavailable.");
        else console.warn("[signing] The signature timestamp failed:", error);
      }
    }

    const prepared = (await storageService.getObject(session.revisionKey)).body;

    if (!signedContentDigest(prepared).equals(contentDigest)) {
      throw new SignerSignatureError(
        "The prepared document changed while the signer was away.",
      );
    }

    const signed = fillSignature(prepared, cms);
    const signedSha256 = sha256Hex(signed);

    await storageService.putObject({
      body: signed,
      contentType: "application/pdf",
      key: session.revisionKey,
    });

    const result = await submitSigningForToken(
      secret.token,
      secret.submission,
      {
        database,
        env,
        mixedAccount,
        providerSignature: {
          baseSha256: session.baseSha256,
          ...(verifiedRecipient ? { verifiedRecipient } : {}),
          providerId: provider.id,
          evidence: {
            ...(mixed ? { certificateSha256 } : {}),
            certificateIssuer: checked.issuer,
            certificateSerialNumber: checked.serialNumber,
            ...(mixed?.policy.version === 4
              ? {}
              : { certificateSubject: checked.subject }),
            certificateValidTo: Math.floor(checked.validTo.getTime() / 1000),
            level: session.level,
            method: step.method ?? null,
            provider: provider.name,
            qualified: checked.qualified,
            timestamped,
          },
          revision: {
            bytes: signed,
            key: session.revisionKey,
            sha256: signedSha256,
          },
          sessionId: session.id,
          submittedAt: session.submittedAt,
        },
        requestMeta,
        storageService,
        verifiedMethods: verifiedMethodsFor(secret.token),
      },
    );

    // The revision this one was built on is inside it now. Saving the
    // submission deleted it (see commitProviderRevision in signing.ts).
    return { redirectPath: result.redirectPath };
  } catch (error) {
    await failSession(session, database, storageService, "signing");

    if (session.mixedSigning) {
      console.warn("[signing] Mixed certificate completion refused.");
      throw new ProviderSigningError(
        "No se pudo validar o guardar la firma con certificado.",
        error instanceof SignerNameError ? "name" : "failed",
        secret.token,
      );
    }
    if (error instanceof SignerSignatureError) {
      console.error("[signing] The provider's signature was refused:", error);
      throw new ProviderSigningError(
        error.message,
        error instanceof SignerNameError ? "name" : "failed",
        secret.token,
        { cause: error },
      );
    }

    throw new ProviderSigningError(
      error instanceof Error ? error.message : "Signing failed.",
      "failed",
      secret.token,
      { cause: error },
    );
  }
}
