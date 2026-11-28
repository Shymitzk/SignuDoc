import assert from "node:assert/strict";
import { createHash, randomUUID, sign, X509Certificate } from "node:crypto";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { registerHooks } from "node:module";
import { makeSyntheticFnmtPki } from "./services/fnmt-test-support.ts";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { promisify } from "node:util";

import { PDFDocument, StandardFonts } from "pdf-lib";
import pg from "pg";

import { parseAutoFirmaChallenge } from "./autofirma.ts";
import { createApiKey } from "./api-keys.ts";
import { commitMixedIdentity } from "./mixed-identity.ts";
import { replaceDbPoolForTests } from "./db/connection.ts";
import { openTestDatabase } from "./db/test-database.ts";
import { ELECTRONIC_RECORDS_DISCLOSURE_VERSION } from "./electronic-records-disclosure.ts";
import {
  EnvelopeMutationError,
  getEnvelopeDetailDataForUser,
  getReviewEnvelopeDataForUser,
  replaceDraftEnvelopeFields,
  replaceDraftEnvelopeSigners,
  sendDraftEnvelope,
} from "./envelopes.ts";
import {
  ProviderSigningError,
  resumeProviderSigning,
  startProviderSigning,
} from "./provider-signing.ts";
import { runRetentionSweep } from "./retention.ts";
import { invalidateSettingsCache } from "./settings.ts";
import { verifyAuditChain } from "./services/audit.ts";
import { findSignatures } from "./services/pdf-incremental.ts";
import { parseCertificate, resetValidationCache } from "./services/pdf-ltv.ts";
import { resetSealIdentityCache } from "./services/seal-identity.ts";
import { startTestPki, type TestPki } from "./services/pki-test-support.ts";
import {
  assembleSignedData,
  buildSignedAttributes,
  checkSignerSignature,
  signatureAlgorithmFor,
} from "./services/signer-cms.ts";
import {
  followSigner,
  STAND_IN_CLIENT,
  startProviderStandIns,
  type ProviderStandIns,
} from "./services/signing-provider-test-support.ts";
import { issueSigningLink } from "./services/signing-links.ts";
import { getRecipientCertificateKey } from "./services/storage-keys.ts";
import {
  createStorageService,
  type StorageService,
} from "./services/storage.ts";
import {
  getSigningDocumentForToken,
  getSigningPayloadForToken,
  recordSignerConsent,
  SigningAccessError,
  SigningMutationError,
  submitSigningForToken,
} from "./signing.ts";

// Signatures in the signers' own names, through a signing provider, against
// a real Postgres: the sender's choice, each signer's trip to the provider
// and back, and the signed PDF with one signature per signer. The provider
// is the eID Easy stand-in, signing with certificates from the test CA.
// Run with `npm run test:db`.

const run = promisify(execFile);

let database: pg.Pool;
let storageDir: string;
let storageService: StorageService;
let pki: TestPki;
let standIns: ProviderStandIns;
const createdUsers: string[] = [];
const envBefore = new Map<string, string | undefined>();

function setEnv(values: Record<string, string | undefined>) {
  for (const [name, value] of Object.entries(values)) {
    if (!envBefore.has(name)) {
      envBefore.set(name, process.env[name]);
    }

    if (value === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = value;
    }
  }
}

before(async () => {
  database = await openTestDatabase();
  // The invitation email reads the install's name through the shared pool.
  globalThis.__signudocPgPool = database;
  storageDir = await mkdtemp(path.join(tmpdir(), "signudoc-provider-"));
  resetValidationCache();
  pki = await startTestPki();

  const signer = pki.issueSigner({
    commonName: "Qualified Signer",
    qualified: true,
  });

  standIns = await startProviderStandIns({
    chain: [signer.certificate, pki.caCertificate],
    privateKeyPem: signer.privateKeyPem,
  });
  setEnv({
    APP_URL: "https://sign.example.test",
    // Only the eID Easy stand-in: a CSC provider set in the shell would
    // otherwise be the one these tests use, or find when none is set.
    CSC_API_URL: undefined,
    CSC_CLIENT_ID: undefined,
    CSC_CLIENT_SECRET: undefined,
    EIDEASY_API_URL: standIns.eidEasyUrl,
    EIDEASY_CLIENT_ID: STAND_IN_CLIENT.id,
    EIDEASY_SECRET: STAND_IN_CLIENT.secret,
    EMAIL_CAPTURE_DIR: path.join(storageDir, "outbox"),
    EMAIL_DRIVER: "capture",
    SEAL_TIMESTAMP_URL: undefined,
    SIGNING_PROVIDER: undefined,
    STORAGE_DRIVER: "local",
    STORAGE_LOCAL_DIR: storageDir,
  });
  storageService = createStorageService();
});

after(async () => {
  await database.query(`delete from public."user" where id = any($1)`, [
    createdUsers,
  ]);
  await database.end();

  for (const [name, value] of envBefore) {
    if (value === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = value;
    }
  }

  await standIns.close();
  await pki.close();
  resetValidationCache();
  await rm(storageDir, { force: true, recursive: true });
});

/** A draft with two signers, each with a signature field. */
async function createDraft() {
  const userId = randomUUID();
  const envelopeId = randomUUID();
  const sourcePdf = await PDFDocument.create();
  const font = await sourcePdf.embedFont(StandardFonts.Helvetica);

  sourcePdf
    .addPage([612, 792])
    .drawText("Supply agreement", { font, x: 72, y: 720 });

  const sourceBytes = await sourcePdf.save();
  const sourceKey = `test/${envelopeId}/source.pdf`;

  createdUsers.push(userId);
  await storageService.putObject({
    body: sourceBytes,
    contentType: "application/pdf",
    key: sourceKey,
  });
  await database.query(
    `insert into public."user" (id, name, email, role) values ($1, 'Sam Sender', $2, 'user')`,
    [userId, `${userId}@example.test`],
  );
  await database.query(
    `
      insert into envelopes (
        id, user_id, title, status, source_pdf_key, source_pdf_filename,
        source_pdf_size_bytes, page_count, source_pdf_hash
      ) values ($1, $2, 'Supply agreement', 'draft', $3, 'supply.pdf', $4, 1, $5)
    `,
    [
      envelopeId,
      userId,
      sourceKey,
      sourceBytes.length,
      createHash("sha256").update(sourceBytes).digest("hex"),
    ],
  );
  await database.query(
    `
      insert into envelope_pages (id, envelope_id, page_number, width_pt, height_pt)
      values ($1, $2, 1, 612, 792)
    `,
    [randomUUID(), envelopeId],
  );

  const saved = await replaceDraftEnvelopeSigners(
    userId,
    envelopeId,
    {
      signers: [
        { email: "riley@example.test", name: "Riley Recipient" },
        { email: "casey@example.test", name: "Casey Second" },
      ],
    },
    database,
  );
  const [riley, casey] = saved.signers.map((signer) => signer.id);
  const fields = await replaceDraftEnvelopeFields(
    userId,
    envelopeId,
    {
      fields: [
        {
          height: 0.06,
          page: 1,
          required: true,
          signerId: riley,
          type: "signature",
          width: 0.3,
          x: 0.1,
          y: 0.6,
        },
        {
          height: 0.04,
          page: 1,
          required: true,
          signerId: riley,
          type: "text",
          width: 0.3,
          x: 0.1,
          y: 0.7,
        },
        {
          height: 0.06,
          page: 1,
          required: true,
          signerId: casey,
          type: "signature",
          width: 0.3,
          x: 0.5,
          y: 0.6,
        },
      ],
    },
    database,
  );
  const fieldsFor = (signerId: string) =>
    fields.fields
      .filter((field) => field.signerId === signerId)
      .map((field) => ({ id: field.id!, type: field.type }));

  return {
    casey: { fields: fieldsFor(casey!), id: casey!, name: "Casey Second" },
    envelopeId,
    riley: { fields: fieldsFor(riley!), id: riley!, name: "Riley Recipient" },
    userId,
  };
}

function send(
  draft: { envelopeId: string; userId: string },
  signatureLevel: "advanced" | "qualified" | "simple",
) {
  return sendDraftEnvelope(
    draft.userId,
    draft.envelopeId,
    {
      senderEmail: "sam@example.test",
      senderName: "Sam Sender",
      signatureLevel,
    },
    { database },
  );
}

/**
 * A signing link for whoever's turn it is, and their consent. (The real
 * link went out by email.)
 */
async function linkFor(
  signerId: string,
  account: { userId: string; sessionId: string } | null = null,
) {
  const link = await issueSigningLink({ expiresInSeconds: 3600 });

  await database.query(
    `
      update signers
      set signing_token_hash = $1, signing_token_expires_at = $2
      where id = $3
    `,
    [link.tokenHash, link.exp, signerId],
  );
  await recordSignerConsent(
    link.token,
    {
      language: "en",
      disclosureVersion: ELECTRONIC_RECORDS_DISCLOSURE_VERSION,
    },
    { database, authenticatedAccountFor: async () => account },
  );

  return link.token;
}

function submissionFor(signer: {
  fields: { id: string; type: string }[];
  name: string;
}) {
  return {
    clientTimezoneOffsetMinutes: 0,
    fields: signer.fields.map((field) =>
      field.type === "signature"
        ? {
            fieldId: field.id,
            inputMethod: "typed",
            type: "signature",
            value: signer.name,
          }
        : { fieldId: field.id, type: field.type, value: "Senior buyer" },
    ),
  };
}

const certificates = new Map<string, ReturnType<TestPki["issueSigner"]>>();

/** A qualified certificate in this name, from the test CA. */
function certificateFor(name: string) {
  const issued =
    certificates.get(name) ??
    pki.issueSigner({ commonName: name, qualified: true });

  certificates.set(name, issued);

  return {
    chain: [issued.certificate, pki.caCertificate],
    privateKeyPem: issued.privateKeyPem,
  };
}

/**
 * The signer goes to the provider, signs (with a certificate in their own
 * name, unless `as` names someone else), and comes back.
 */
async function signAtProvider(
  token: string,
  signer: { fields: { id: string; type: string }[]; name: string },
  { as = signer.name }: { as?: string } = {},
) {
  standIns.setSigner(certificateFor(as));

  const started = await startProviderSigning(token, submissionFor(signer), {
    database,
    storageService,
  });
  const query = await followSigner(started.redirectUrl);

  return {
    query,
    finish: () =>
      resumeProviderSigning(query.get("state") ?? "", query, {
        database,
        storageService,
        verifiedMethodsFor: () => [],
      }),
  };
}

async function sessionStates(envelopeId: string) {
  const result = await database.query<{ state: string }>(
    `select state from provider_signing_sessions where envelope_id = $1`,
    [envelopeId],
  );

  // Sessions started in the same second have no order between them.
  return result.rows.map((row) => row.state).sort();
}

async function stored(key: string) {
  return (await storageService.headObject(key)).exists;
}

type Draft = Awaited<ReturnType<typeof createDraft>>;

function syntheticCms(
  { chain, privateKeyPem }: ReturnType<typeof certificateFor>,
  digest: Buffer,
) {
  const certificate = parseCertificate(chain[0]!);
  const signedAttributes = buildSignedAttributes({
    certificate: certificate.der,
    contentDigest: digest,
  });
  return assembleSignedData({
    certificates: chain,
    signedAttributes,
    signature: sign("sha256", signedAttributes, privateKeyPem),
    signatureAlgorithm: signatureAlgorithmFor(certificate),
  });
}

function fingerprint(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex");
}

async function trustedMixedFixture(draft: Draft) {
  const cwd = await mkdtemp(path.join(storageDir, "customer-ca-"));
  const openssl = (...args: string[]) => run("openssl", args, { cwd });
  await openssl(
    "req",
    "-new",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-days",
    "1",
    "-subj",
    "/CN=Isolated SignuDoc CA",
    "-keyout",
    "ca.key",
    "-out",
    "ca.pem",
    "-addext",
    "basicConstraints=critical,CA:TRUE,pathlen:0",
    "-addext",
    "keyUsage=critical,keyCertSign,cRLSign",
    "-addext",
    "subjectKeyIdentifier=hash",
  );
  await writeFile(
    path.join(cwd, "leaf.ext"),
    [
      "basicConstraints=critical,CA:FALSE",
      "keyUsage=critical,digitalSignature",
      "subjectKeyIdentifier=hash",
      "authorityKeyIdentifier=keyid:always",
    ].join("\n"),
  );
  const root = new X509Certificate(await readFile(path.join(cwd, "ca.pem")))
    .raw;
  async function issue(who: string, name: string, serial: string) {
    await openssl(
      "req",
      "-new",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-subj",
      `/CN=${name}`,
      "-keyout",
      `${who}.key`,
      "-out",
      `${who}.csr`,
    );
    await openssl(
      "x509",
      "-req",
      "-CA",
      "ca.pem",
      "-CAkey",
      "ca.key",
      "-set_serial",
      serial,
      "-days",
      "1",
      "-in",
      `${who}.csr`,
      "-out",
      `${who}.pem`,
      "-extfile",
      "leaf.ext",
    );
    const leaf = new X509Certificate(
      await readFile(path.join(cwd, `${who}.pem`)),
    ).raw;
    return {
      chain: [leaf, root],
      privateKeyPem: await readFile(path.join(cwd, `${who}.key`), "utf8"),
    };
  }
  const provider = await issue("provider", draft.riley.name, "1234");
  const customer = await issue("customer", draft.casey.name, "1235");
  await writeFile(path.join(cwd, "db"), "");
  await writeFile(
    path.join(cwd, "ca.cnf"),
    `[ca]
  default_ca = issuing
  [issuing]
  certificate = ca.pem
  private_key = ca.key
  database = db
  default_md = sha256
  default_crl_days = 1
  `,
  );
  await openssl("ca", "-config", "ca.cnf", "-gencrl", "-out", "ca.crl");
  await openssl("ca", "-config", "ca.cnf", "-revoke", "provider.pem");
  await openssl("ca", "-config", "ca.cnf", "-gencrl", "-out", "revoked.crl");
  const account = { userId: draft.userId, sessionId: randomUUID() };
  await database.query(
    `UPDATE public."user" SET email = $2, name = $3, "emailVerified" = true WHERE id = $1`,
    [draft.userId, `riley+${draft.userId}@example.test`, draft.riley.name],
  );
  const providerEmail = `riley+${draft.userId}@example.test`;
  await database.query("UPDATE signers SET email = $2 WHERE id = $1", [
    draft.riley.id,
    providerEmail,
  ]);
  await database.query(
    `INSERT INTO public.session (id, "userId", token, "expiresAt") VALUES ($1, $2, $3, now() + interval '1 hour')`,
    [account.sessionId, account.userId, randomUUID()],
  );
  return {
    provider,
    customer,
    account,
    providerEmail,
    revokedCrl: path.join(cwd, "revoked.crl"),
    env: {
      SIGNING_PROVIDER: "autofirma",
      AUTOFIRMA_TEST_CERT_SHA256: fingerprint(provider.chain[0]!),
      MIXED_SIGNING_PROVIDER_USER_ID: draft.userId,
      MIXED_CERTIFICATE_OPENSSL_PATH: (
        await run("which", ["openssl"])
      ).stdout.trim(),
      MIXED_CERTIFICATE_TRUST_ROOTS_PATH: path.join(cwd, "ca.pem"),
      MIXED_CERTIFICATE_CRLS_PATH: path.join(cwd, "ca.crl"),
    },
  };
}

test("v4 HTTP accepts a preselected certificate only with its matching, freshly checked CMS", async (t) => {
  const draft = await createDraft();
  const { account, providerEmail } = await trustedMixedFixture(draft);
  const pki = await makeSyntheticFnmtPki(storageDir);
  setEnv({
    ...pki.config,
    SIGNING_PROVIDER: "autofirma",
    MIXED_IDENTITY_ISSUANCE: "on",
    AUTOFIRMA_TEST_CERT_SHA256: fingerprint(pki.first.chain[0]!),
    MIXED_SIGNING_PROVIDER_USER_ID: account.userId,
  });
  const variant = "?synthetic-fnmt-flow";
  const base = (relative: string) => new URL(relative, import.meta.url).href;
  const pins = base("./services/fnmt-citizen-identity.ts");
  const variantModules = new Set([
    pins,
    base("./services/mixed-certificate-policy.ts"),
    base("./signing.ts"),
    base("./provider-signing.ts"),
    base("./envelopes.ts"),
  ]);
  // Substitute only the public CA fingerprints in an isolated module graph.
  // All certificate, CRL, CMS, session and PostgreSQL checks are real.
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      const target = specifier.startsWith("@/")
        ? base(`../${specifier.slice(2)}.ts`)
        : /^next\/[a-z-]+$/.test(specifier)
          ? `${specifier}.js`
          : specifier;
      const result = nextResolve(target, context);
      return context.parentURL?.endsWith(variant) &&
        variantModules.has(result.url)
        ? { ...result, url: result.url + variant }
        : result;
    },
    load(url, context, nextLoad) {
      const loaded = nextLoad(url, context);
      if (url !== pins + variant) return loaded;
      const source = String(loaded.source)
        .replace(
          /(FNMT_ROOT_SHA256\s*=\s*)"[a-f0-9]{64}"/,
          `$1"${fingerprint(pki.root)}"`,
        )
        .replace(
          /(FNMT_USUARIOS_SHA256\s*=\s*)"[a-f0-9]{64}"/,
          `$1"${fingerprint(pki.issuer)}"`,
        );
      assert.ok(
        source.includes(fingerprint(pki.root)) &&
          source.includes(fingerprint(pki.issuer)),
      );
      return { ...loaded, source };
    },
  });
  const actualFetch = globalThis.fetch;
  const endpoints: string[] = [];
  let offline = false;
  t.mock.method(
    globalThis,
    "fetch",
    async (url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url).startsWith("http://127.0.0.1:"))
        return actualFetch(url, init);
      endpoints.push(String(url));
      const bytes = pki.responses.get(String(url));
      assert.ok(
        bytes,
        "only the fixed FNMT ARL and signed partitions are allowed",
      );
      return offline
        ? new Response(null, { status: 503 })
        : new Response(new Uint8Array(bytes));
    },
  );
  try {
    const syntheticEnvelopes = (await import(
      base("./envelopes.ts") + variant
    )) as typeof import("./envelopes.ts");
    const syntheticSigning = (await import(
      base("./signing.ts") + variant
    )) as typeof import("./signing.ts");
    const start = (
      await import(
        base("../app/api/signing/[token]/provider/start/route.ts") + variant
      )
    )
      .POST as (typeof import("../app/api/signing/[token]/provider/start/route.ts"))["POST"];
    const complete = (
      await import(
        base("../app/api/signing/provider/autofirma/route.ts") + variant
      )
    )
      .POST as (typeof import("../app/api/signing/provider/autofirma/route.ts"))["POST"];
    const origin = new URL(process.env.APP_URL!).origin;
    const server = createServer(async (incoming, outgoing) => {
      try {
        const url = new URL(incoming.url!, origin);
        const buffers: Buffer[] = [];
        for await (const chunk of incoming) buffers.push(Buffer.from(chunk));
        const request = new Request(url, {
          method: "POST",
          body: Buffer.concat(buffers),
          headers: incoming.headers as Record<string, string>,
        });
        const response = url.pathname.endsWith("/start")
          ? await start(request, {
              params: Promise.resolve({ token: url.pathname.split("/")[3]! }),
            })
          : await complete(request);
        outgoing.writeHead(
          response.status,
          Object.fromEntries(response.headers),
        );
        outgoing.end(Buffer.from(await response.arrayBuffer()));
      } catch {
        outgoing.writeHead(500).end();
      }
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    t.after(
      () =>
        new Promise<void>((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve())),
        ),
    );
    const addr = server.address();
    assert.ok(addr && typeof addr !== "string");
    const post = (url: string, data: unknown) =>
      fetch(`http://127.0.0.1:${addr.port}${url}`, {
        method: "POST",
        body: JSON.stringify(data),
        headers: {
          origin,
          "content-type": "application/json",
          "user-agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/150.0.0.0",
        },
      });
    const outbox = () =>
      readdir(path.join(storageDir, "outbox")).catch((): string[] => []);
    const before = (await outbox()).length;
    await syntheticEnvelopes.sendDraftEnvelope(
      draft.userId,
      draft.envelopeId,
      {
        senderEmail: providerEmail,
        senderName: draft.riley.name,
        mixedSigning: {
          ...mixedOptIn(draft),
          mode: "verified-recipient",
          customerIdentity: { spanishId: "00000000T", verifiedBySender: true },
        },
      },
      { database },
    );
    assert.equal((await outbox()).length, before + 1);
    assert.deepEqual(
      endpoints.slice(-2),
      [...pki.responses.keys()].slice(0, 2),
    );
    const firstToken = await linkFor(draft.riley.id, account);
    const syntheticProvider = (await import(
      base("./provider-signing.ts") + variant
    )) as typeof import("./provider-signing.ts");
    const firstInput = {
      ...submissionFor(draft.riley),
      mixedSigningMethod: "certificate",
    };
    const options = {
      database,
      storageService,
      authenticatedAccountFor: async () => account,
    };
    const firstStart = await syntheticProvider.startProviderSigning(
      firstToken,
      firstInput,
      options,
    );
    const firstChallenge = parseAutoFirmaChallenge(
      new URL(firstStart.redirectUrl).hash,
    );
    assert.ok(firstChallenge);
    assert.equal(firstChallenge.pin, fingerprint(pki.first.chain[0]!));
    const firstCompletion = {
      ...options,
      verifiedMethodsFor: () => [],
      localCms: syntheticCms(
        pki.first,
        Buffer.from(firstChallenge.digest, "base64"),
      ),
    };
    await assert.rejects(
      syntheticProvider.resumeProviderSigning(
        firstChallenge.state,
        new URLSearchParams(),
        {
          ...firstCompletion,
          authenticatedAccountFor: async () => ({
            ...account,
            sessionId: randomUUID(),
          }),
        },
      ),
      /sesión no puede continuar/,
    );
    await syntheticProvider.resumeProviderSigning(
      firstChallenge.state,
      new URLSearchParams(),
      firstCompletion,
    );
    const afterFirst = (await outbox()).length;
    assert.equal(afterFirst, before + 2);
    const previousKey = (await mixedStatus(draft)).revision_key;
    assert.ok(previousKey);
    const basePdf = (await storageService.getObject(previousKey)).body;
    const token = await linkFor(draft.casey.id);
    const startUrl = `/api/signing/${token}/provider/start`;
    const input = {
      ...submissionFor(draft.casey),
      mixedSigningMethod: "certificate",
    };
    const begin = (leaf?: Buffer) =>
      post(startUrl, {
        ...input,
        ...(leaf
          ? { autoFirmaSelectedCertificate: leaf.toString("base64") }
          : {}),
      });
    const locked = async () =>
      (
        await database.query<{ locked: boolean }>(
          "SELECT mixed_certificate_selected AS locked FROM signers WHERE id=$1",
          [draft.casey.id],
        )
      ).rows[0]?.locked;
    assert.equal((await begin()).status, 400);
    assert.equal((await begin(pki.first.chain[0])).status, 422);
    offline = true;
    assert.equal((await begin(pki.customer.chain[0])).status, 503);
    assert.equal(await locked(), false);
    assert.deepEqual(await sessionStates(draft.envelopeId), ["completed"]);
    assert.equal((await outbox()).length, afterFirst);
    offline = false;

    const claim = async () => {
      const response = await begin(pki.customer.chain[0]);
      assert.equal(response.status, 200, await response.clone().text());
      const url = new URL((await response.json()).redirectUrl);
      assert.equal(url.pathname, "/sign/autofirma");
      assert.equal(url.searchParams.has("pin"), false);
      const challenge = parseAutoFirmaChallenge(url.hash);
      assert.ok(challenge);
      assert.equal(challenge.pin, fingerprint(pki.customer.chain[0]!));
      assert.equal(await locked(), true);
      return challenge;
    };
    const finish = (
      challenge: Awaited<ReturnType<typeof claim>>,
      signer = pki.customer,
    ) =>
      post("/api/signing/provider/autofirma", {
        state: challenge.state,
        cms: syntheticCms(
          signer,
          Buffer.from(challenge.digest, "base64"),
        ).toString("base64"),
      });
    const expired = await claim();
    await database.query(
      "UPDATE provider_signing_sessions SET expires_at=0 WHERE id=$1",
      [expired.state],
    );
    assert.equal((await finish(expired)).status, 409);
    const wrong = await claim();
    const callsBeforeWrong = endpoints.length;
    // Another certificate for the same signed DNI is not this session's pin.
    assert.equal((await finish(wrong, pki.renewal)).status, 422);
    assert.equal(endpoints.length, callsBeforeWrong);
    const unavailable = await claim();
    offline = true;
    assert.equal((await finish(unavailable)).status, 422);
    assert.equal(await locked(), true);
    await assert.rejects(
      syntheticSigning.submitSigningForToken(
        token,
        { ...input, mixedSigningMethod: "simple" },
        { database, storageService },
      ),
      /cannot switch/,
    );
    assert.equal((await outbox()).length, afterFirst);
    offline = false;
    const superseded = await claim();
    const final = await claim();
    assert.equal((await finish(superseded)).status, 409);
    const completed = await finish(final);
    assert.equal(completed.status, 200, await completed.clone().text());
    assert.equal((await finish(final)).status, 409);
    assert.deepEqual(endpoints.slice(-2), [
      "https://www.cert.fnmt.es/crls/ARLFNMTRCM.crl",
      "https://www.cert.fnmt.es/crlsacusu/CRLU7102.crl",
    ]);
    const state = await mixedStatus(draft);
    assert.equal(state.status, "completed");
    const pdf = (await storageService.getObject(state.signed_pdf_key!)).body;
    assert.deepEqual(pdf.subarray(0, basePdf.length), basePdf);
    verifyMixedPdf(
      pdf,
      fingerprint(pki.first.chain[0]!),
      fingerprint(pki.customer.chain[0]!),
    );
    assert.equal((await verifyAuditChain(draft.envelopeId, database)).ok, true);
    const rows = (
      await database.query(
        "SELECT state, secret_data FROM provider_signing_sessions WHERE envelope_id=$1",
        [draft.envelopeId],
      )
    ).rows;
    assert.equal(rows.length, 6);
    assert.deepEqual(rows.map((row) => row.state).sort(), [
      "completed",
      "completed",
      "failed",
      "failed",
      "failed",
      "failed",
    ]);
    assert.ok(rows.every((row) => row.secret_data === ""));
    const independent = await mkdtemp(path.join(storageDir, "v4-cms-"));
    for (const signature of findSignatures(pdf)) {
      const [, prefixEnd, suffixStart, suffixLength] = signature.byteRange;
      const content = Buffer.concat([
        pdf.subarray(0, prefixEnd),
        pdf.subarray(suffixStart, suffixStart + suffixLength),
      ]);
      await writeFile(path.join(independent, "content"), content, {
        mode: 0o600,
      });
      await writeFile(
        path.join(independent, "signature.der"),
        signature.contents,
        { mode: 0o600 },
      );
      const verified = await run(
        pki.config.MIXED_CERTIFICATE_OPENSSL_PATH,
        [
          "cms",
          "-verify",
          "-binary",
          "-inform",
          "DER",
          "-in",
          "signature.der",
          "-content",
          "content",
          "-noverify",
          "-out",
          "/dev/null",
        ],
        { cwd: independent },
      );
      assert.match(verified.stderr, /CMS Verification successful/);
    }
  } finally {
    hooks.deregister();
    setEnv({
      ...Object.fromEntries(
        Object.keys(pki.config).map((key) => [key, undefined]),
      ),
      SIGNING_PROVIDER: undefined,
      MIXED_IDENTITY_ISSUANCE: undefined,
      AUTOFIRMA_TEST_CERT_SHA256: undefined,
      MIXED_SIGNING_PROVIDER_USER_ID: undefined,
    });
  }
});

function mixedOptIn(draft: Draft, customerCertificateSha256?: string) {
  return {
    providerSignerId: draft.riley.id,
    customerSignerId: draft.casey.id,
    ...(customerCertificateSha256 ? { customerCertificateSha256 } : {}),
  };
}

function sendMixed(
  draft: Draft,
  opts: Partial<Parameters<typeof sendDraftEnvelope>[2]> = {},
) {
  return sendDraftEnvelope(
    draft.userId,
    draft.envelopeId,
    {
      senderEmail: `riley+${draft.userId}@example.test`,
      senderName: draft.riley.name,
      mixedSigning: mixedOptIn(draft),
      ...opts,
    },
    { database },
  );
}

async function mixedStatus(draft: Draft) {
  return (
    await database.query<{
      status: string;
      revision_key: string | null;
      signed_pdf_key: string | null;
      mixed_signing_policy: Record<string, string> | null;
    }>(
      "SELECT status, revision_key, signed_pdf_key, mixed_signing_policy FROM envelopes WHERE id = $1",
      [draft.envelopeId],
    )
  ).rows[0]!;
}

async function localFirma(
  token: string,
  payload: unknown,
  signer: ReturnType<typeof certificateFor>,
  account:
    Awaited<ReturnType<typeof trustedMixedFixture>>["account"] | null = null,
) {
  const { redirectUrl } = await startProviderSigning(token, payload, {
    database,
    storageService,
    authenticatedAccountFor: async () => account,
  });
  const challenge = parseAutoFirmaChallenge(new URL(redirectUrl).hash);
  assert.ok(challenge);
  const cms = syntheticCms(signer, Buffer.from(challenge.digest, "base64"));
  return (returnAccount = account, returnStorage = storageService) =>
    resumeProviderSigning(challenge.state, new URLSearchParams(), {
      database,
      storageService: returnStorage,
      localCms: cms,
      authenticatedAccountFor: async () => returnAccount,
      verifiedMethodsFor: () => [],
    });
}

function verifyMixedPdf(
  pdf: Uint8Array,
  expectedFirst: string,
  expectedSecond?: string,
) {
  const signatures = findSignatures(pdf).filter(
    (signature) => signature.subFilter === "ETSI.CAdES.detached",
  );
  assert.equal(signatures.length, 2);
  const checked = signatures.map((signature) => {
    const [, firstLength, restStart, restLength] = signature.byteRange;
    const digest = createHash("sha256")
      .update(pdf.subarray(0, firstLength))
      .update(pdf.subarray(restStart, restStart + restLength))
      .digest();
    return checkSignerSignature(signature.contents, digest, {
      level: "advanced",
    });
  });
  assert.equal(fingerprint(checked[0]!.certificate.der), expectedFirst);
  if (expectedSecond)
    assert.equal(fingerprint(checked[1]!.certificate.der), expectedSecond);
  else {
    assert.notEqual(fingerprint(checked[1]!.certificate.der), expectedFirst);
    assert.doesNotMatch(checked[1]!.subject, /Casey Second/);
  }
}

for (const method of ["simple", "certificate"] as const) {
  test(`mixed AutoFirma provider then explicit customer ${method} wins a cross-method race`, async (t) => {
    const logs: string[] = [];
    for (const level of ["info", "warn", "error"] as const) {
      t.mock.method(console, level, (...args: unknown[]) =>
        logs.push(args.map(String).join(" ")),
      );
    }
    const draft = await createDraft();
    const { provider, customer, account, env, providerEmail } =
      await trustedMixedFixture(draft);
    const firstPin = fingerprint(provider.chain[0]!);
    const customerPin = fingerprint(customer.chain[0]!);
    setEnv(env);
    try {
      assert.equal(
        (
          await getReviewEnvelopeDataForUser(
            draft.userId,
            draft.envelopeId,
            database,
          )
        )?.mixedSigningAvailable,
        true,
      );
      await assert.rejects(send(draft, "advanced"), EnvelopeMutationError);
      await assert.rejects(
        sendMixed(draft, { delivery: "embedded" }),
        EnvelopeMutationError,
      );
      await assert.rejects(
        sendMixed(draft, {
          mixedSigning: {
            providerSignerId: draft.casey.id,
            customerSignerId: draft.riley.id,
          },
        }),
        EnvelopeMutationError,
      );
      await sendMixed(draft, { mixedSigning: mixedOptIn(draft, customerPin) });
      const sent = await mixedStatus(draft);
      assert.deepEqual(sent.mixed_signing_policy, {
        ...mixedOptIn(draft, customerPin),
        version: 2,
        senderUserId: draft.userId,
        providerCertificateSha256: firstPin,
        providerAccountEmail: providerEmail,
        providerAccountName: draft.riley.name,
      });
      await assert.rejects(
        database.query(
          "UPDATE envelopes SET mixed_signing_policy = NULL WHERE id = $1",
          [draft.envelopeId],
        ),
        /immutable/,
      );
      const invites = async () =>
        (
          await database.query<{ recipient: string }>(
            `SELECT metadata->>'recipient' AS recipient FROM audit_events
          WHERE envelope_id = $1 AND event = 'email_sent' AND metadata->>'template' = 'signing_invitation' ORDER BY sequence`,
            [draft.envelopeId],
          )
        ).rows.map(({ recipient }) => recipient);
      assert.deepEqual(await invites(), [providerEmail]);
      const first = await linkFor(draft.riley.id, account);
      await assert.rejects(linkFor(draft.casey.id), SigningAccessError);
      assert.equal((await mixedStatus(draft)).signed_pdf_key, null);
      const firstSubmission = submissionFor(draft.riley);
      await assert.rejects(
        submitSigningForToken(
          first,
          { ...firstSubmission, mixedSigningMethod: "simple" },
          { database, storageService },
        ),
        SigningMutationError,
      );
      await assert.rejects(
        submitSigningForToken(first, firstSubmission, {
          database,
          storageService,
        }),
        SigningMutationError,
      );
      const wrongFirst = await localFirma(
        first,
        firstSubmission,
        customer,
        account,
      );
      await assert.rejects(wrongFirst(), ProviderSigningError);
      const providerFinish = await localFirma(
        first,
        firstSubmission,
        provider,
        account,
      );
      await providerFinish();
      const halfway = await mixedStatus(draft);
      assert.equal(halfway.status, "sent");
      assert.equal(halfway.signed_pdf_key, null);
      assert.ok(halfway.revision_key);
      const firstRevision = (
        await storageService.getObject(halfway.revision_key)
      ).body;
      assert.deepEqual(await invites(), [providerEmail, "casey@example.test"]);

      const second = await linkFor(draft.casey.id);
      const payload = await getSigningPayloadForToken(second, { database });
      assert.equal(payload.state, "ready");
      if (payload.state === "ready") {
        assert.deepEqual(payload.mixedCustomerChoice, {
          certificateAvailable: true,
        });
        assert.deepEqual(payload.visibleFields, []);
      }
      assert.deepEqual(
        (await getSigningDocumentForToken(second, { database, storageService }))
          .body,
        firstRevision,
      );
      const fields = submissionFor(draft.casey);
      await assert.rejects(
        submitSigningForToken(second, fields, { database, storageService }),
        SigningMutationError,
      );
      await assert.rejects(
        startProviderSigning(
          second,
          { ...fields, mixedSigningMethod: "simple" },
          { database, storageService },
        ),
        SigningMutationError,
      );
      const chosen = { ...fields, mixedSigningMethod: method };
      const simple = { ...fields, mixedSigningMethod: "simple" };
      const certificate = { ...fields, mixedSigningMethod: "certificate" };
      if (method === "simple") {
        const providerReturn = await localFirma(second, certificate, customer);
        const corrupted = firstRevision.slice();
        corrupted[0] ^= 1;
        await storageService.putObject({
          key: halfway.revision_key,
          body: corrupted,
          contentType: "application/pdf",
        });
        await assert.rejects(
          getSigningDocumentForToken(second, { database, storageService }),
          SigningMutationError,
        );
        await assert.rejects(
          submitSigningForToken(second, chosen, { database, storageService }),
          SigningMutationError,
        );
        await storageService.putObject({
          key: halfway.revision_key,
          body: firstRevision,
          contentType: "application/pdf",
        });
        // The certificate has already claimed its session and writes its
        // own temp revision; it has not acquired the envelope completion lock.
        const claimantReady = Promise.withResolvers<void>();
        const releaseCertificate = Promise.withResolvers<void>();
        const paused: StorageService = {
          ...storageService,
          async putObject(input) {
            claimantReady.resolve();
            await releaseCertificate.promise;
            return storageService.putObject(input);
          },
        };
        const losing = assert.rejects(
          providerReturn(null, paused),
          ProviderSigningError,
        );
        try {
          await Promise.race([
            claimantReady.promise,
            losing.then(() => {
              throw new Error("Certificate did not enter the race");
            }),
          ]);
          await submitSigningForToken(second, simple, {
            database,
            storageService,
          });
        } finally {
          releaseCertificate.resolve();
          await losing;
        }
      } else {
        const wrongCustomer = await localFirma(
          second,
          chosen,
          certificateFor(draft.casey.name),
        );
        await assert.rejects(wrongCustomer(), ProviderSigningError);
        assert.equal((await mixedStatus(draft)).signed_pdf_key, null);
        const stale = await localFirma(second, chosen, customer);
        const current = await localFirma(second, chosen, customer);
        await assert.rejects(stale(), ProviderSigningError);
        const simpleReady = Promise.withResolvers<void>();
        const releaseSimple = Promise.withResolvers<void>();
        const paused: StorageService = {
          ...storageService,
          async headObject(key) {
            simpleReady.resolve();
            await releaseSimple.promise;
            return storageService.headObject(key);
          },
        };
        const losing = assert.rejects(
          submitSigningForToken(second, simple, {
            database,
            storageService: paused,
          }),
        );
        try {
          await Promise.race([
            simpleReady.promise,
            losing.then(() => {
              throw new Error("Simple did not enter the race");
            }),
          ]);
          const results = await Promise.allSettled([current(), current()]);
          assert.equal(
            results.filter(({ status }) => status === "fulfilled").length,
            1,
          );
        } finally {
          releaseSimple.resolve();
          await losing;
        }
      }
      const finished = await mixedStatus(draft);
      assert.equal(finished.status, "completed");
      const completions = await database.query(
        "SELECT id FROM audit_events WHERE envelope_id=$1 AND event='completed'",
        [draft.envelopeId],
      );
      assert.equal(completions.rowCount, 1);
      assert.ok(logs.some((log) => log.includes('"event":"signed"')));
      for (const privateValue of [
        draft.riley.name,
        draft.casey.name,
        providerEmail,
        firstPin,
        customerPin,
      ]) {
        assert.ok(
          logs.every((log) => !log.includes(privateValue)),
          "Mixed operational log exposed protected evidence",
        );
      }
      assert.ok(finished.signed_pdf_key);
      const pdf = (await storageService.getObject(finished.signed_pdf_key))
        .body;
      assert.deepEqual(pdf.subarray(0, firstRevision.length), firstRevision);
      verifyMixedPdf(
        pdf,
        firstPin,
        method === "certificate" ? customerPin : undefined,
      );
      const signedRows = (
        await database.query<{ metadata: Record<string, unknown> }>(
          "SELECT metadata FROM audit_events WHERE envelope_id=$1 AND event='signed' ORDER BY sequence",
          [draft.envelopeId],
        )
      ).rows;
      assert.deepEqual(
        signedRows.map(({ metadata }) => metadata.mixedSigningMethod),
        ["certificate", method],
      );
      assert.equal(
        signedRows[0]?.metadata.mixedProviderAccountId,
        account.userId,
      );
      assert.equal(
        Boolean(signedRows[1]?.metadata.providerSignature),
        method === "certificate",
      );
      assert.equal(
        (await verifyAuditChain(draft.envelopeId, database)).ok,
        true,
      );
    } finally {
      setEnv({
        SIGNING_PROVIDER: undefined,
        AUTOFIRMA_TEST_CERT_SHA256: undefined,
        MIXED_CERTIFICATE_OPENSSL_PATH: undefined,
        MIXED_CERTIFICATE_TRUST_ROOTS_PATH: undefined,
        MIXED_CERTIFICATE_CRLS_PATH: undefined,
      });
    }
  });
}

test("issued v4 keeps explicit simple choice, DB writer protection and link-only completion", async () => {
  const draft = await createDraft();
  const { account, env, providerEmail } = await trustedMixedFixture(draft);
  setEnv({ ...env, MIXED_IDENTITY_ISSUANCE: "off" });
  const before = await readdir(path.join(storageDir, "outbox")).catch(
    (): string[] => [],
  );
  const spanishId = "00000000T";
  const commitment = commitMixedIdentity(
    Buffer.alloc(32, 42),
    { envelopeId: draft.envelopeId, signerId: draft.casey.id },
    spanishId,
  );
  const policy = {
    ...mixedOptIn(draft),
    version: 4,
    customerIdentityCommitment: commitment,
    providerCertificateSha256: env.AUTOFIRMA_TEST_CERT_SHA256,
    senderUserId: draft.userId,
    providerAccountEmail: providerEmail,
    providerAccountName: draft.riley.name,
  };
  // Seed exactly an issued v4 without using a real FNMT person's certificate.
  // Issuance/return trust is covered separately by the synthetic PKI suite.
  const tx = await database.connect();
  try {
    await tx.query("BEGIN");
    await tx.query(
      "SELECT set_config('signudoc.mixed_signing_writer', '4', true)",
    );
    await tx.query(
      `UPDATE envelopes SET status='sent', signature_level='advanced', signature_provider='autofirma', delivery='email', sent_at=$3, mixed_signing_policy=$2 WHERE id=$1`,
      [draft.envelopeId, policy, Math.floor(Date.now() / 1000)],
    );
    await tx.query("UPDATE signers SET status='notified' WHERE id=$1", [
      draft.riley.id,
    ]);
    await tx.query("COMMIT");
  } finally {
    await tx.query("ROLLBACK");
    tx.release();
  }
  await assert.rejects(
    database.query(
      `SELECT set_config('signudoc.mixed_signing_writer', '3', true); UPDATE signers SET mixed_certificate_selected=true WHERE id='${draft.riley.id}'`,
    ),
    /Incompatible mixed signing writer/,
  );
  const options = { database, storageService };
  const first = await linkFor(draft.riley.id, account);
  const certificate = (signer: typeof draft.riley) => ({
    ...submissionFor(signer),
    mixedSigningMethod: "certificate",
  });
  await assert.rejects(
    startProviderSigning(first, certificate(draft.riley), {
      ...options,
      authenticatedAccountFor: async () => account,
    }),
    { statusCode: 503, message: /FNMT revocation status/ },
  );
  assert.deepEqual(await sessionStates(draft.envelopeId), []);
  const simple = (signer: typeof draft.riley) => ({
    ...submissionFor(signer),
    mixedSigningMethod: "simple",
  });
  await assert.rejects(
    submitSigningForToken(first, simple(draft.riley), options),
    /authorized account/,
  );
  await submitSigningForToken(first, simple(draft.riley), {
    ...options,
    mixedAccount: account,
  });
  const halfway = await mixedStatus(draft);
  assert.ok(halfway.revision_key);
  const priorPdf = (await storageService.getObject(halfway.revision_key)).body;
  const second = await linkFor(draft.casey.id);
  const payload = await getSigningPayloadForToken(second, { database });
  assert.equal(payload.state, "ready");
  assert.deepEqual(payload.mixedSignerChoice, {
    certificateAvailable: true,
    certificatePreselection: true,
    certificateSelected: false,
  });
  await assert.rejects(
    startProviderSigning(second, certificate(draft.casey), options),
    { statusCode: 400, message: /No certificate was selected/ },
  );
  assert.deepEqual(await sessionStates(draft.envelopeId), []);
  assert.ok(payload.providerSignature?.autoFirma);
  assert.ok(!JSON.stringify(payload).includes(commitment));
  await assert.rejects(
    submitSigningForToken(second, submissionFor(draft.casey), options),
    SigningMutationError,
  );
  await submitSigningForToken(second, simple(draft.casey), options);
  const completed = await mixedStatus(draft);
  assert.equal(completed.status, "completed");
  assert.deepEqual(completed.mixed_signing_policy, policy);
  const resultPdf = (await storageService.getObject(completed.signed_pdf_key!))
    .body;
  assert.deepEqual(resultPdf.subarray(0, priorPdf.length), priorPdf);
  assert.equal((await verifyAuditChain(draft.envelopeId, database)).ok, true);
  const audit = (
    await database.query(
      "SELECT metadata FROM audit_events WHERE envelope_id=$1",
      [draft.envelopeId],
    )
  ).rows;
  assert.ok(!JSON.stringify(audit).includes(commitment));
  const messages = await Promise.all(
    (await readdir(path.join(storageDir, "outbox")))
      .filter((name) => !before.includes(name) && name.endsWith(".json"))
      .map(async (name) =>
        JSON.parse(
          await readFile(path.join(storageDir, "outbox", name), "utf8"),
        ),
      ),
  );
  assert.equal(messages.length, 4); // next invitation, two signer completions, sender completion
  for (const message of messages) {
    assert.ok(!message.attachments?.length);
    assert.ok(!JSON.stringify(message).includes(spanishId));
    assert.ok(!JSON.stringify(message).includes(commitment));
  }
});

for (const firstMethod of ["simple", "certificate"] as const) {
  for (const secondMethod of ["simple", "certificate"] as const) {
    test(`each signer chooses: ${firstMethod} then ${secondMethod} preserves both revisions`, async () => {
      const draft = await createDraft();
      const { provider, customer, account, env, providerEmail } =
        await trustedMixedFixture(draft);
      const firstPin = fingerprint(provider.chain[0]!);
      const secondPin = fingerprint(customer.chain[0]!);
      setEnv(env);
      const bound = firstMethod !== "simple" || secondMethod !== "simple";
      const inbox = async () => {
        const dir = path.join(storageDir, "outbox");
        const entries = await readdir(dir).catch(() => []);
        const emails = await Promise.all(
          entries
            .filter((name) => name.endsWith(".json"))
            .map(
              async (name) =>
                JSON.parse(await readFile(path.join(dir, name), "utf8")) as {
                  template: string;
                  to: string[];
                },
            ),
        );
        return emails
          .filter((entry) => entry.template === "signing_invitation")
          .flatMap((entry) => entry.to);
      };
      const options = { database, storageService };
      const before = await inbox();
      const invitations = async () => {
        const after = await inbox();
        for (const prior of before) after.splice(after.indexOf(prior), 1);
        return after.sort();
      };
      const opts = {
        ...mixedOptIn(draft, bound ? secondPin : undefined),
        mode: "each-signer-chooses" as const,
      };
      setEnv({ MIXED_SIGNING_V3_ISSUANCE: "on" });
      await assert.rejects(
        sendMixed(draft, { mixedSigning: opts, signatureLevel: "advanced" }),
        /Omit signatureLevel/,
      );
      await sendMixed(draft, { mixedSigning: opts });
      setEnv({ MIXED_SIGNING_V3_ISSUANCE: "off" });
      const issued = await mixedStatus(draft);
      assert.equal(issued.mixed_signing_policy?.version, 3);
      assert.deepEqual(await invitations(), [providerEmail]);
      await assert.rejects(
        database.query(`SET LOCAL signudoc.mixed_signing_writer = '2';
        UPDATE signers SET status='signed' WHERE id='${draft.riley.id}'`),
        /Incompatible mixed signing writer/,
      );
      const first = await linkFor(draft.riley.id, account);
      const firstPayload = await getSigningPayloadForToken(first, { database });
      assert.equal(firstPayload.state, "ready");
      assert.deepEqual(firstPayload.mixedSignerChoice, {
        certificateAvailable: true,
        certificateSelected: false,
      });
      const firstFields = submissionFor(draft.riley);
      const firstInput = { ...firstFields, mixedSigningMethod: firstMethod };
      await assert.rejects(
        submitSigningForToken(first, firstFields, {
          ...options,
          mixedAccount: account,
        }),
        SigningMutationError,
      );
      await assert.rejects(
        startProviderSigning(first, firstFields, options),
        SigningMutationError,
      );
      if (firstMethod === "simple") {
        await assert.rejects(
          submitSigningForToken(first, firstInput, options),
          /authorized account/,
        );
        await assert.rejects(
          startProviderSigning(first, firstInput, options),
          SigningMutationError,
        );
        if (secondMethod === "simple") {
          const certificateInput = {
            ...firstFields,
            mixedSigningMethod: "certificate",
          };
          const certificateOptions = {
            ...options,
            authenticatedAccountFor: async () => account,
          };
          await assert.rejects(
            startProviderSigning(first, certificateInput, {
              ...certificateOptions,
              browserHeaders: new Headers({
                "user-agent":
                  "Mozilla/5.0 (Linux; Android 14) Chrome/150.0 Mobile",
              }),
            }),
            /same link from your email/,
          );
          await assert.rejects(
            startProviderSigning(first, certificateInput, {
              ...certificateOptions,
              env: { ...process.env, MIXED_CERTIFICATE_CRLS_PATH: undefined },
            }),
            /AutoFirma is unavailable/,
          );
          await assert.rejects(
            startProviderSigning(first, certificateInput, {
              ...certificateOptions,
              env: {
                ...process.env,
                APP_URL: undefined,
                BETTER_AUTH_URL: undefined,
              },
            }),
            /APP_URL/,
          );
          assert.deepEqual(await sessionStates(draft.envelopeId), []);
          const afterFailure = await getSigningPayloadForToken(first, {
            database,
          });
          assert.equal(afterFailure.state, "ready");
          assert.equal(
            afterFailure.mixedSignerChoice?.certificateSelected,
            false,
          );
          const unusableStorage: StorageService = {
            ...storageService,
            async putObject(input) {
              if (input.contentType === "application/pdf")
                throw new Error("Synthetic first revision write failure");
              return storageService.putObject(input);
            },
          };
          await assert.rejects(
            startProviderSigning(first, certificateInput, {
              ...certificateOptions,
              storageService: unusableStorage,
            }),
            /Synthetic first revision write failure/,
          );
          const afterWriteFailure = await getSigningPayloadForToken(first, {
            database,
          });
          assert.equal(afterWriteFailure.state, "ready");
          assert.equal(
            afterWriteFailure.mixedSignerChoice?.certificateSelected,
            false,
          );
          assert.deepEqual(await sessionStates(draft.envelopeId), []);
          await assert.rejects(
            submitSigningForToken(first, firstInput, {
              ...options,
              mixedAccount: account,
              storageService: unusableStorage,
            }),
            /Synthetic first revision write failure/,
          );
          assert.equal((await mixedStatus(draft)).revision_key, null);
          assert.deepEqual(await invitations(), [providerEmail]);
        }
        await submitSigningForToken(first, firstInput, {
          ...options,
          mixedAccount: account,
        });
      } else {
        const wrongCertificate = await localFirma(
          first,
          firstInput,
          customer,
          account,
        );
        await assert.rejects(wrongCertificate(), ProviderSigningError);
        assert.deepEqual(await invitations(), [providerEmail]);
        await assert.rejects(
          submitSigningForToken(
            first,
            { ...firstFields, mixedSigningMethod: "simple" },
            { ...options, mixedAccount: account },
          ),
          /cannot switch/,
        );
        await (
          await localFirma(first, firstInput, provider, account)
        )();
      }
      assert.deepEqual(
        await invitations(),
        [providerEmail, "casey@example.test"].sort(),
      );
      const halfway = await mixedStatus(draft);
      assert.equal(halfway.status, "sent");
      assert.equal(halfway.signed_pdf_key, null);
      assert.ok(halfway.revision_key);
      const firstRevision = (
        await storageService.getObject(halfway.revision_key)
      ).body;
      const second = await linkFor(draft.casey.id);
      const secondPayload = await getSigningPayloadForToken(second, {
        database,
      });
      assert.equal(secondPayload.state, "ready");
      assert.deepEqual(secondPayload.mixedSignerChoice, {
        certificateAvailable: bound,
        certificateSelected: false,
      });
      assert.deepEqual(
        (await getSigningDocumentForToken(second, options)).body,
        firstRevision,
      );
      const secondFields = submissionFor(draft.casey);
      const secondInput = { ...secondFields, mixedSigningMethod: secondMethod };
      await assert.rejects(
        submitSigningForToken(second, secondFields, options),
        SigningMutationError,
      );
      if (!bound) {
        assert.equal(secondPayload.providerSignature, null);
        await assert.rejects(
          startProviderSigning(
            second,
            { ...secondFields, mixedSigningMethod: "certificate" },
            options,
          ),
          SigningMutationError,
        );
      }
      if (secondMethod === "simple") {
        await submitSigningForToken(second, secondInput, options);
      } else {
        const wrongCertificate = await localFirma(
          second,
          secondInput,
          provider,
        );
        await assert.rejects(wrongCertificate(), ProviderSigningError);
        const locked = await getSigningPayloadForToken(second, { database });
        assert.equal(locked.state, "ready");
        assert.equal(locked.mixedSignerChoice?.certificateSelected, true);
        await assert.rejects(
          submitSigningForToken(
            second,
            { ...secondFields, mixedSigningMethod: "simple" },
            options,
          ),
          /cannot switch/,
        );
        await (
          await localFirma(second, secondInput, customer)
        )();
      }
      const done = await mixedStatus(draft);
      assert.equal(done.status, "completed");
      assert.deepEqual(done.mixed_signing_policy, issued.mixed_signing_policy);
      assert.ok(done.signed_pdf_key);
      const pdf = (await storageService.getObject(done.signed_pdf_key)).body;
      assert.deepEqual(pdf.subarray(0, firstRevision.length), firstRevision);
      const signatures = findSignatures(pdf).filter(
        (sig) => sig.subFilter === "ETSI.CAdES.detached",
      );
      assert.equal(signatures.length, 2);
      for (const [index, signature] of signatures.entries()) {
        const [, firstLength, restStart, restLength] = signature.byteRange;
        const digest = createHash("sha256")
          .update(pdf.subarray(0, firstLength))
          .update(pdf.subarray(restStart, restStart + restLength))
          .digest();
        const certificate = checkSignerSignature(signature.contents, digest, {
          level: "advanced",
        });
        const method = index === 0 ? firstMethod : secondMethod;
        if (method === "certificate") {
          assert.equal(
            fingerprint(certificate.certificate.der),
            index === 0 ? firstPin : secondPin,
          );
        } else {
          assert.notEqual(fingerprint(certificate.certificate.der), firstPin);
          assert.notEqual(fingerprint(certificate.certificate.der), secondPin);
          assert.doesNotMatch(
            certificate.subject,
            /Riley Recipient|Casey Second/,
          );
        }
      }
      const events = await database.query<{
        method: string;
        provider: boolean;
      }>(
        `SELECT metadata->>'mixedSigningMethod' AS method, metadata ? 'providerSignature' AS provider
         FROM audit_events WHERE envelope_id=$1 AND event='signed' ORDER BY sequence`,
        [draft.envelopeId],
      );
      assert.deepEqual(
        events.rows,
        [firstMethod, secondMethod].map((method) => ({
          method,
          provider: method === "certificate",
        })),
      );
    });
  }
}

test("a mixed customer without a bound certificate must still explicitly choose simple", async () => {
  const draft = await createDraft();
  const { provider, account, env } = await trustedMixedFixture(draft);
  setEnv(env);
  try {
    await sendMixed(draft);
    const first = await linkFor(draft.riley.id, account);
    await (
      await localFirma(first, submissionFor(draft.riley), provider, account)
    )();
    const second = await linkFor(draft.casey.id);
    const payload = await getSigningPayloadForToken(second, { database });
    assert.equal(payload.state, "ready");
    if (payload.state === "ready") {
      assert.deepEqual(payload.mixedCustomerChoice, {
        certificateAvailable: false,
      });
      assert.equal(payload.providerSignature, null);
    }
    const fields = submissionFor(draft.casey);
    await assert.rejects(
      startProviderSigning(
        second,
        { ...fields, mixedSigningMethod: "certificate" },
        { database, storageService },
      ),
      SigningMutationError,
    );
    await assert.rejects(
      submitSigningForToken(second, fields, { database, storageService }),
      SigningMutationError,
    );
    await submitSigningForToken(
      second,
      { ...fields, mixedSigningMethod: "simple" },
      { database, storageService },
    );
    assert.equal((await mixedStatus(draft)).status, "completed");
  } finally {
    setEnv({
      SIGNING_PROVIDER: undefined,
      AUTOFIRMA_TEST_CERT_SHA256: undefined,
    });
  }
});

test("mixed sending rolls back an unsent invitation and rejects shared signing steps", async () => {
  const draft = await createDraft();
  const { env } = await trustedMixedFixture(draft);
  const outbox = process.env.EMAIL_CAPTURE_DIR;
  setEnv(env);
  try {
    await database.query(
      "UPDATE signers SET signing_step = 1 WHERE envelope_id = $1",
      [draft.envelopeId],
    );
    await assert.rejects(sendMixed(draft), EnvelopeMutationError);
    await database.query("UPDATE signers SET signing_step = 2 WHERE id = $1", [
      draft.casey.id,
    ]);
    const notADirectory = path.join(storageDir, "failed-outbox");
    await writeFile(notADirectory, "test failure, not a directory");
    setEnv({ EMAIL_CAPTURE_DIR: notADirectory });
    await assert.rejects(sendMixed(draft));
    assert.equal((await mixedStatus(draft)).status, "draft");
    assert.equal((await mixedStatus(draft)).mixed_signing_policy, null);
    setEnv({ EMAIL_CAPTURE_DIR: outbox });
    await sendMixed(draft);
    assert.equal((await mixedStatus(draft)).status, "sent");
  } finally {
    setEnv({
      EMAIL_CAPTURE_DIR: outbox,
      SIGNING_PROVIDER: undefined,
      AUTOFIRMA_TEST_CERT_SHA256: undefined,
    });
  }
});

test("mixed sending requires the configured verified account with matching first-recipient identity and compatible writer", async () => {
  const draft = await createDraft();
  const { env, providerEmail } = await trustedMixedFixture(draft);
  setEnv(env);
  const forbidden = (error: unknown) =>
    error instanceof EnvelopeMutationError && error.statusCode === 403;
  try {
    setEnv({ MIXED_SIGNING_PROVIDER_USER_ID: undefined });
    await assert.rejects(sendMixed(draft), EnvelopeMutationError);
    setEnv({ MIXED_SIGNING_PROVIDER_USER_ID: randomUUID() });
    await assert.rejects(sendMixed(draft), forbidden);
    setEnv(env);
    await assert.rejects(
      sendMixed(draft, { senderEmail: "unbound@example.test" }),
      forbidden,
    );
    await database.query(
      `UPDATE public."user" SET "emailVerified" = false WHERE id=$1`,
      [draft.userId],
    );
    await assert.rejects(sendMixed(draft), forbidden);
    await database.query(
      `UPDATE public."user" SET "emailVerified" = true WHERE id=$1`,
      [draft.userId],
    );
    await database.query("UPDATE signers SET name='Other name' WHERE id=$1", [
      draft.riley.id,
    ]);
    await assert.rejects(sendMixed(draft), forbidden);
    await database.query(
      "UPDATE signers SET name=$2, email='wrong@example.test' WHERE id=$1",
      [draft.riley.id, draft.riley.name],
    );
    await assert.rejects(sendMixed(draft), forbidden);
    await database.query("UPDATE signers SET email=$2 WHERE id=$1", [
      draft.riley.id,
      providerEmail,
    ]);
    // Simulate a replica using the prior INSERT/UPDATE protocol.
    await assert.rejects(
      database.query(
        `UPDATE envelopes SET status='sent', signature_level='advanced',
      signature_provider='autofirma', mixed_signing_policy=$2 WHERE id=$1`,
        [draft.envelopeId, { ...mixedOptIn(draft), version: 1 }],
      ),
      /Incompatible mixed signing writer/,
    );
    await sendMixed(draft);
    await assert.rejects(
      database.query("UPDATE signers SET name='Other name' WHERE id=$1", [
        draft.riley.id,
      ]),
      /Mixed signer identity is immutable/,
    );
    await assert.rejects(
      database.query("UPDATE signers SET status='signed' WHERE id=$1", [
        draft.riley.id,
      ]),
      /Incompatible mixed signing writer/,
    );
    await assert.rejects(
      database.query("UPDATE envelopes SET status='completed' WHERE id=$1", [
        draft.envelopeId,
      ]),
      /Incompatible mixed signing writer/,
    );
    assert.equal((await mixedStatus(draft)).status, "sent");
  } finally {
    setEnv(Object.fromEntries(Object.keys(env).map((key) => [key, undefined])));
  }
});

test("mixed first signature needs its initiating live account session and a non-revoked trusted pinned certificate", async () => {
  const draft = await createDraft();
  const { provider, account, env, revokedCrl } =
    await trustedMixedFixture(draft);
  setEnv(env);
  try {
    await sendMixed(draft);
    const token = await linkFor(draft.riley.id, account);
    const input = submissionFor(draft.riley);
    const forbidden = (error: unknown) =>
      error instanceof SigningMutationError && error.statusCode === 403;
    await assert.rejects(
      recordSignerConsent(
        token,
        {
          language: "en",
          disclosureVersion: ELECTRONIC_RECORDS_DISCLOSURE_VERSION,
        },
        { database },
      ),
      forbidden,
    );
    await assert.rejects(
      startProviderSigning(token, input, { database, storageService }),
      forbidden,
    );
    await assert.rejects(
      startProviderSigning(token, input, {
        database,
        storageService,
        authenticatedAccountFor: async () => ({
          ...account,
          userId: randomUUID(),
        }),
      }),
      forbidden,
    );
    await database.query(
      `UPDATE public."user" SET name='Changed after send' WHERE id=$1`,
      [draft.userId],
    );
    await assert.rejects(
      startProviderSigning(token, input, {
        database,
        storageService,
        authenticatedAccountFor: async () => account,
      }),
      forbidden,
    );
    await database.query(`UPDATE public."user" SET name=$2 WHERE id=$1`, [
      draft.userId,
      draft.riley.name,
    ]);
    const correct = await localFirma(token, input, provider, account);
    await assert.rejects(correct(null), ProviderSigningError);
    await assert.rejects(
      correct({ ...account, sessionId: randomUUID() }),
      ProviderSigningError,
    );
    assert.deepEqual(await sessionStates(draft.envelopeId), ["pending"]);
    setEnv({ MIXED_CERTIFICATE_CRLS_PATH: revokedCrl });
    await assert.rejects(correct(), ProviderSigningError);
    assert.equal((await mixedStatus(draft)).revision_key, null);
    setEnv(env);
    const retry = await localFirma(token, input, provider, account);
    await database.query(
      `UPDATE public.session SET "expiresAt"=now() - interval '1 second' WHERE id=$1`,
      [account.sessionId],
    );
    await assert.rejects(retry(), ProviderSigningError);
    assert.equal((await mixedStatus(draft)).revision_key, null);
    assert.deepEqual(await sessionStates(draft.envelopeId), [
      "failed",
      "failed",
    ]);
    await database.query(
      `UPDATE public.session SET "expiresAt"=now() + interval '1 hour' WHERE id=$1`,
      [account.sessionId],
    );
    await (
      await localFirma(token, input, provider, account)
    )();
    assert.ok((await mixedStatus(draft)).revision_key);
  } finally {
    setEnv(Object.fromEntries(Object.keys(env).map((key) => [key, undefined])));
  }
});

test("a legacy single-signer AutoFirma pilot still works without mixed session or trust configuration", async () => {
  const draft = await createDraft();
  await database.query("DELETE FROM signers WHERE id=$1", [draft.casey.id]);
  const provider = certificateFor(draft.riley.name);
  setEnv({
    SIGNING_PROVIDER: "autofirma",
    AUTOFIRMA_TEST_CERT_SHA256: fingerprint(provider.chain[0]!),
    MIXED_SIGNING_PROVIDER_USER_ID: undefined,
    MIXED_CERTIFICATE_CRLS_PATH: undefined,
  });
  try {
    await send(draft, "advanced");
    const token = await linkFor(draft.riley.id);
    await (
      await localFirma(token, submissionFor(draft.riley), provider)
    )();
    assert.equal((await mixedStatus(draft)).status, "completed");
    assert.equal((await mixedStatus(draft)).mixed_signing_policy, null);
  } finally {
    setEnv({
      SIGNING_PROVIDER: undefined,
      AUTOFIRMA_TEST_CERT_SHA256: undefined,
    });
  }
});

for (const choice of [false, true]) {
  test(`public HTTP API sends a ${choice ? "v3 choice" : "legacy mixed"} draft once and waits for the human first turn`, () =>
    testMixedApi(choice));
}

test("HTTP v4 issuance after a synthetic successful FNMT preflight", () =>
  testMixedApi(false, true));

async function testMixedApi(choice: boolean, syntheticV4 = false) {
  const seed = await createDraft();
  const other = await createDraft();
  const { provider, customer, account, env, providerEmail } =
    await trustedMixedFixture(seed);
  setEnv({ ...env, MIXED_SIGNING_V3_ISSUANCE: "off" });
  const sendRoute = new URL(
    "../app/api/v1/envelopes/[id]/send/route.ts",
    import.meta.url,
  );
  const v4Variant = "?synthetic-fnmt-preflight";
  const apiEnvelopes = new URL("./api/envelopes.ts", import.meta.url).href;
  const coreEnvelopes = new URL("./envelopes.ts", import.meta.url).href;
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      const target = specifier.startsWith("@/")
        ? new URL(`../${specifier.slice(2)}.ts`, import.meta.url).href
        : /^next\/[a-z-]+$/.test(specifier)
          ? `${specifier}.js`
          : specifier;
      if (context.parentURL === coreEnvelopes + v4Variant) {
        // Only this isolated module graph substitutes successful preflight.
        // The verifier itself is exercised with signed synthetic CRLs elsewhere.
        const stub =
          target === "./services/mixed-certificate-policy.ts"
            ? 'export const readMixedProviderSpanishId = async () => "00000001R";'
            : null;
        if (stub)
          return nextResolve(
            `data:text/javascript,${encodeURIComponent(stub)}`,
            context,
          );
      }
      const result = nextResolve(target, context);
      if (
        context.parentURL?.endsWith(v4Variant) &&
        (result.url === apiEnvelopes || result.url === coreEnvelopes)
      )
        return { ...result, url: result.url + v4Variant };
      return result;
    },
  });
  const keys: string[] = [];
  let server: ReturnType<typeof createServer> | undefined;
  try {
    const create = (await import("../app/api/v1/envelopes/route.ts")).POST;
    let send = (await import("../app/api/v1/envelopes/[id]/send/route.ts"))
      .POST;
    // Real HTTP framing and real Next handlers, without a separate server
    // process sharing fixtures or a real mail/provider endpoint.
    server = createServer(async (incoming, outgoing) => {
      try {
        const buffers: Buffer[] = [];
        for await (const chunk of incoming) buffers.push(Buffer.from(chunk));
        const url = new URL(incoming.url ?? "", "http://localhost");
        const request = new Request(url, {
          method: "POST",
          headers: incoming.headers as Record<string, string>,
          body: Buffer.concat(buffers),
        });
        const match = /^\/api\/v1\/envelopes\/([^/]+)\/send$/.exec(
          url.pathname,
        );
        const result = match
          ? await send(request, { params: Promise.resolve({ id: match[1]! }) })
          : await create(request);
        outgoing.writeHead(result.status, Object.fromEntries(result.headers));
        outgoing.end(Buffer.from(await result.arrayBuffer()));
      } catch {
        outgoing.writeHead(500).end();
      }
    });
    const listener = server;
    await new Promise<void>((resolve) =>
      listener.listen(0, "127.0.0.1", resolve),
    );
    const address = listener.address();
    assert.ok(address && typeof address === "object");
    const url = `http://127.0.0.1:${address.port}/api/v1/envelopes`;
    const otherEmail = `${other.userId}@example.test`;
    await database.query(
      `UPDATE public."user" SET role='admin', "emailVerified"=true WHERE id=ANY($1)`,
      [[seed.userId, other.userId]],
    );
    async function key(userId: string, email: string, scope: "read" | "write") {
      const issued = await createApiKey(
        { userId, email },
        { scope, expiresInDays: null, name: "Synthetic mixed API fixture" },
        database,
      );
      keys.push(issued.summary.id);
      return issued.key;
    }
    const write = await key(seed.userId, providerEmail, "write");
    const read = await key(seed.userId, providerEmail, "read");
    const outsider = await key(other.userId, otherEmail, "write");
    const document = await PDFDocument.create();
    document.addPage([612, 792]);
    const source = await document.save();
    const customerEmail = `api-customer+${seed.userId}@example.test`;
    const draftInput = {
      title: "Synthetic mixed API",
      signers: [
        { name: seed.riley.name, email: providerEmail, ref: "first" },
        { name: seed.casey.name, email: customerEmail, ref: "second" },
      ],
      fields: ["first", "second"].map((signer, i) => ({
        signer,
        page: 1,
        type: "signature",
        required: true,
        width: 0.3,
        height: 0.06,
        x: 0.1 + i * 0.4,
        y: 0.6,
      })),
    };
    const requested = {
      providerSignerId: seed.riley.id,
      customerSignerId: seed.casey.id,
    };
    function createRequest(data: Record<string, unknown>, token = write) {
      const form = new FormData();
      form.set("data", JSON.stringify(data));
      form.set(
        "file",
        new Blob([new Uint8Array(source)], { type: "application/pdf" }),
        "contract.pdf",
      );
      return fetch(url, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: form,
      });
    }
    assert.equal(
      (
        await createRequest({
          ...draftInput,
          send: { permittedUseConfirmed: true, mixedSigning: requested },
        })
      ).status,
      400,
    );
    assert.equal(
      (await createRequest({ ...draftInput, mixedSigning: requested })).status,
      400,
    );
    const made = await createRequest(draftInput);
    assert.equal(made.status, 201, await made.clone().text());
    const draft = (await made.json()) as {
      id: string;
      status: string;
      signers: { id: string; status: string }[];
    };
    assert.equal(draft.status, "draft");
    const mixedSigning = {
      providerSignerId: draft.signers[0]!.id,
      customerSignerId: draft.signers[1]!.id,
      customerCertificateSha256: fingerprint(customer.chain[0]!),
    };
    const body = {
      permittedUseConfirmed: true,
      mixedSigning: {
        ...mixedSigning,
        ...(choice ? { mode: "each-signer-chooses" } : {}),
      },
    };
    function sendRequest(
      token: string,
      payload: unknown,
      idem?: string,
      id = draft.id,
    ) {
      return fetch(`${url}/${id}/send`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          ...(idem ? { "idempotency-key": idem } : {}),
        },
        body: JSON.stringify(payload),
      });
    }
    assert.equal((await sendRequest(read, body)).status, 403);
    await database.query(
      `UPDATE public."user" SET "emailVerified"=false WHERE id=$1`,
      [seed.userId],
    );
    assert.equal((await sendRequest(write, body)).status, 401);
    await database.query(
      `UPDATE public."user" SET "emailVerified"=true WHERE id=$1`,
      [seed.userId],
    );
    assert.equal((await sendRequest(outsider, body)).status, 404);
    assert.equal(
      (
        await sendRequest(
          outsider,
          { ...body, mixedSigning: mixedOptIn(other) },
          undefined,
          other.envelopeId,
        )
      ).status,
      403,
    );
    assert.equal(
      (await sendRequest(write, { ...body, delivery: "embedded" })).status,
      400,
    );
    assert.equal(
      (await sendRequest(write, { ...body, signatureLevel: "simple" })).status,
      400,
    );
    assert.equal(
      (await sendRequest(write, { ...body, signatureLevel: "qualified" }))
        .status,
      400,
    );
    assert.equal(
      (await sendRequest(write, { ...body, mixedSigning: null })).status,
      400,
    );
    assert.equal(
      (
        await sendRequest(write, {
          ...body,
          mixedSigning: {
            providerSignerId: mixedSigning.customerSignerId,
            customerSignerId: mixedSigning.providerSignerId,
          },
        })
      ).status,
      400,
    );
    const outbox = path.join(storageDir, "outbox");
    async function invitations() {
      const messages = await Promise.all(
        (await readdir(outbox).catch(() => []))
          .filter((f) => f.endsWith(".json"))
          .map(
            async (f) =>
              JSON.parse(await readFile(path.join(outbox, f), "utf8")) as {
                template: string;
                to: string[];
                text: string;
              },
          ),
      );
      return messages.filter(
        (m) =>
          m.template === "signing_invitation" &&
          m.to.some((x) => x === providerEmail || x === customerEmail),
      );
    }
    assert.deepEqual(await invitations(), []);
    const verified = {
      permittedUseConfirmed: true,
      mixedSigning: {
        mode: "verified-recipient",
        providerSignerId: mixedSigning.providerSignerId,
        customerSignerId: mixedSigning.customerSignerId,
        customerIdentity: { spanishId: "00000000T", verifiedBySender: true },
      },
    };
    const v4Idem = `verified-${seed.userId}`;
    setEnv({
      MIXED_IDENTITY_ISSUANCE: "off",
      MIXED_IDENTITY_HMAC_KEY: "7".repeat(64),
    });
    for (const [options, status] of [
      [verified, 503],
      [
        {
          ...verified,
          mixedSigning: {
            ...verified.mixedSigning,
            customerCertificateSha256: mixedSigning.customerCertificateSha256,
          },
        },
        400,
      ],
      [
        {
          ...verified,
          mixedSigning: {
            ...verified.mixedSigning,
            customerIdentity: {
              spanishId: "00000000T",
              verifiedBySender: false,
            },
          },
        },
        400,
      ],
    ] as const) {
      const refusal = await sendRequest(write, options, v4Idem);
      assert.equal(refusal.status, status);
      assert.doesNotMatch(await refusal.text(), /00000000T/);
    }
    setEnv({ MIXED_IDENTITY_ISSUANCE: "on" });
    const uncertified = await sendRequest(write, verified, v4Idem);
    assert.equal(uncertified.status, 503);
    const denial = await uncertified.text();
    assert.match(denial, /certificate profile is not ready/);
    assert.doesNotMatch(denial, /00000000T/);
    const unchangedV4 = await database.query(
      "SELECT status, mixed_signing_policy FROM envelopes WHERE id=$1",
      [draft.id],
    );
    assert.deepEqual(unchangedV4.rows[0], {
      status: "draft",
      mixed_signing_policy: null,
    });
    assert.equal(
      (
        await database.query(
          "SELECT 1 FROM api_idempotency WHERE idempotency_key = $1",
          [v4Idem],
        )
      ).rowCount,
      0,
    );
    assert.deepEqual(await invitations(), []);
    if (syntheticV4) {
      send = (await import(sendRoute.href + v4Variant)).POST;
      const issued = await sendRequest(write, verified, v4Idem);
      assert.equal(issued.status, 200, await issued.clone().text());
      const snapshot = await issued.json();
      assert.equal(snapshot.signatureLevel, "mixed");
      assert.equal(snapshot.status, "sent");
      assert.deepEqual(
        snapshot.signers.map((s: { status: string }) => s.status),
        ["notified", "pending"],
      );
      const commitment = commitMixedIdentity(
        Buffer.from("7".repeat(64), "hex"),
        { envelopeId: draft.id, signerId: mixedSigning.customerSignerId },
        "00000000T",
      );
      const policy = (
        await database.query(
          "SELECT mixed_signing_policy FROM envelopes WHERE id=$1",
          [draft.id],
        )
      ).rows[0].mixed_signing_policy;
      assert.equal(policy.version, 4);
      assert.equal(policy.customerIdentityCommitment, commitment);
      assert.ok(!JSON.stringify(policy).includes("00000000T"));
      assert.doesNotMatch(
        JSON.stringify(snapshot),
        /00000000T|customerIdentityCommitment/,
      );
      assert.ok(!JSON.stringify(snapshot).includes(commitment));
      setEnv({ MIXED_IDENTITY_ISSUANCE: "off" });
      const replay = await sendRequest(write, verified, v4Idem);
      assert.equal(replay.status, 200);
      assert.equal(replay.headers.get("Idempotent-Replayed"), "true");
      assert.deepEqual(await replay.json(), snapshot);
      assert.deepEqual(
        (await invitations()).map((m) => m.to),
        [[providerEmail]],
      );
      return;
    }
    setEnv({
      MIXED_IDENTITY_ISSUANCE: undefined,
      MIXED_IDENTITY_HMAC_KEY: undefined,
    });
    const idem = `mixed-${seed.userId}`;
    if (choice) {
      for (const setting of [undefined, "off", "ON"]) {
        setEnv({ MIXED_SIGNING_V3_ISSUANCE: setting });
        const blocked = await sendRequest(write, body, idem);
        assert.equal(blocked.status, 503);
        assert.match((await blocked.json()).error.message, /v3.*disabled/);
        assert.equal(blocked.headers.get("Idempotent-Replayed"), null);
      }
      const unchanged = await database.query(
        "SELECT status, mixed_signing_policy FROM envelopes WHERE id=$1",
        [draft.id],
      );
      assert.deepEqual(unchanged.rows[0], {
        status: "draft",
        mixed_signing_policy: null,
      });
      assert.deepEqual(await invitations(), []);
      setEnv({ MIXED_SIGNING_V3_ISSUANCE: "on" });
    }
    const sent = await sendRequest(write, body, idem);
    assert.equal(sent.status, 200, await sent.clone().text());
    setEnv({ MIXED_SIGNING_V3_ISSUANCE: "off" });
    const snapshot = (await sent.json()) as {
      delivery: string;
      signatureLevel: string;
      status: string;
      signers: { status: string }[];
    };
    assert.equal(snapshot.status, "sent");
    assert.equal(snapshot.delivery, "email");
    assert.equal(snapshot.signatureLevel, choice ? "mixed" : "advanced");
    assert.deepEqual(
      snapshot.signers.map((s) => s.status),
      ["notified", "pending"],
    );
    const replay = await sendRequest(write, body, idem);
    assert.equal(replay.status, 200);
    assert.equal(replay.headers.get("Idempotent-Replayed"), "true");
    assert.deepEqual(await replay.json(), snapshot);
    if (choice) {
      // Simulate a committed send whose response was not saved yet.
      const unrecorded = await database.query(
        `UPDATE api_idempotency SET status_code=NULL, response=NULL
         WHERE api_key_id=$1 AND idempotency_key=$2 AND resource_id=$3`,
        [keys[0], idem, draft.id],
      );
      assert.equal(unrecorded.rowCount, 1);
      const recovered = await sendRequest(write, body, idem);
      assert.equal(recovered.status, 200);
      assert.equal(recovered.headers.get("Idempotent-Replayed"), "true");
      assert.deepEqual(await recovered.json(), snapshot);
    }
    assert.equal(
      (await sendRequest(write, { ...body, signatureLevel: "advanced" }, idem))
        .status,
      choice ? 400 : 422,
    );
    if (choice)
      assert.equal(
        (await sendRequest(write, { ...body, expiresInDays: 3 }, idem)).status,
        422,
      );
    const firstOnly = await invitations();
    assert.deepEqual(
      firstOnly.map((m) => m.to),
      [[providerEmail]],
    );
    const token = firstOnly[0]?.text.match(/\/sign\/([A-Za-z0-9_-]+)/)?.[1];
    assert.ok(token);
    await assert.rejects(
      recordSignerConsent(
        token,
        {
          language: "en",
          disclosureVersion: ELECTRONIC_RECORDS_DISCLOSURE_VERSION,
        },
        { database },
      ),
      SigningMutationError,
    );
    await recordSignerConsent(
      token,
      {
        language: "en",
        disclosureVersion: ELECTRONIC_RECORDS_DISCLOSURE_VERSION,
      },
      { database, authenticatedAccountFor: async () => account },
    );
    const fields = (
      await database.query<{ id: string; type: string }>(
        "SELECT id,type FROM fields WHERE signer_id=$1",
        [mixedSigning.providerSignerId],
      )
    ).rows;
    assert.equal(fields.length, 1);
    await (
      await localFirma(
        token,
        {
          ...submissionFor({ fields, name: seed.riley.name }),
          ...(choice ? { mixedSigningMethod: "certificate" } : {}),
        },
        provider,
        account,
      )
    )();
    assert.deepEqual(
      (await invitations()).flatMap((m) => m.to).sort(),
      [providerEmail, customerEmail].sort(),
    );
    const now = await database.query<{ status: string }>(
      "SELECT status FROM signers WHERE envelope_id=$1 ORDER BY sign_order",
      [draft.id],
    );
    assert.deepEqual(
      now.rows.map((s) => s.status),
      ["signed", "notified"],
    );
    const envelope = await database.query(
      "SELECT status, signed_pdf_key FROM envelopes WHERE id=$1",
      [draft.id],
    );
    assert.deepEqual(envelope.rows[0], {
      status: "sent",
      signed_pdf_key: null,
    });
  } finally {
    if (server?.listening)
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    hooks.deregister();
    await database.query(
      "DELETE FROM api_idempotency WHERE api_key_id=ANY($1)",
      [keys],
    );
    setEnv({
      ...Object.fromEntries(Object.keys(env).map((key) => [key, undefined])),
      MIXED_SIGNING_V3_ISSUANCE: undefined,
      MIXED_IDENTITY_ISSUANCE: undefined,
      MIXED_IDENTITY_HMAC_KEY: undefined,
    });
  }
}

test("the sender can choose a provider's signature only when the install has one", async () => {
  const draft = await createDraft();

  assert.deepEqual(
    (
      await getReviewEnvelopeDataForUser(
        draft.userId,
        draft.envelopeId,
        database,
      )
    )?.signingProvider,
    { name: "eID Easy" },
  );

  setEnv({ EIDEASY_CLIENT_ID: undefined });

  try {
    assert.equal(
      (
        await getReviewEnvelopeDataForUser(
          draft.userId,
          draft.envelopeId,
          database,
        )
      )?.signingProvider,
      null,
    );
    await assert.rejects(
      send(draft, "qualified"),
      (error: unknown) =>
        error instanceof EnvelopeMutationError &&
        error.statusCode === 400 &&
        /no signing provider/.test(error.message),
    );
  } finally {
    setEnv({ EIDEASY_CLIENT_ID: STAND_IN_CLIENT.id });
  }

  const status = await database.query<{ status: string }>(
    `select status from envelopes where id = $1`,
    [draft.envelopeId],
  );

  assert.equal(status.rows[0]?.status, "draft");
});

test("two signers sign with qualified signatures, each in a revision of their own", async (t) => {
  const draft = await createDraft();

  await send(draft, "qualified");

  const sent = await database.query<{
    signature_level: string;
    signature_provider: string;
  }>(
    `select signature_level, signature_provider from envelopes where id = $1`,
    [draft.envelopeId],
  );

  assert.deepEqual(sent.rows[0], {
    signature_level: "qualified",
    signature_provider: "eideasy",
  });

  // Signing here directly is refused: this envelope is signed at the
  // provider.
  const rileyToken = await linkFor(draft.riley.id);

  await assert.rejects(
    submitSigningForToken(rileyToken, submissionFor(draft.riley), {
      database,
      storageService,
    }),
    SigningMutationError,
  );

  // Riley signs.
  const riley = await signAtProvider(rileyToken, draft.riley);
  const rileyDone = await riley.finish();

  assert.ok("redirectPath" in rileyDone);

  const afterRiley = await database.query<{
    revision_key: string;
    revision_sha256: string;
    status: string;
  }>(
    `select revision_key, revision_sha256, status from envelopes where id = $1`,
    [draft.envelopeId],
  );
  const firstRevisionKey = afterRiley.rows[0]!.revision_key;
  const firstRevision = (await storageService.getObject(firstRevisionKey)).body;

  assert.equal(afterRiley.rows[0]!.status, "sent");
  assert.equal(
    createHash("sha256").update(firstRevision).digest("hex"),
    afterRiley.rows[0]!.revision_sha256,
  );
  assert.equal(findSignatures(firstRevision).length, 1);

  // A second return for the same session does not sign again.
  await assert.rejects(
    resumeProviderSigning(riley.query.get("state") ?? "", riley.query, {
      database,
      storageService,
      verifiedMethodsFor: () => [],
    }),
    (error: unknown) =>
      error instanceof ProviderSigningError && error.problem === "expired",
  );

  // Casey signs on top of Riley's revision, and that finishes the envelope.
  const casey = await signAtProvider(
    await linkFor(draft.casey.id),
    draft.casey,
  );

  await casey.finish();

  const finished = await database.query<{
    revision_key: string;
    signed_pdf_key: string;
    status: string;
  }>(
    `select revision_key, signed_pdf_key, status from envelopes where id = $1`,
    [draft.envelopeId],
  );

  assert.equal(finished.rows[0]!.status, "completed");
  assert.deepEqual(await sessionStates(draft.envelopeId), [
    "completed",
    "completed",
  ]);
  // Riley's revision is inside Casey's, so it is not kept on its own.
  assert.equal(await stored(firstRevisionKey), false);

  const signedPdf = (
    await storageService.getObject(finished.rows[0]!.signed_pdf_key)
  ).body;

  // Riley's revision is the start of the signed PDF, byte for byte.
  assert.deepEqual(
    Buffer.from(signedPdf.subarray(0, firstRevision.length)),
    Buffer.from(firstRevision),
  );

  const signatures = findSignatures(signedPdf).filter(
    (signature) => signature.subFilter === "ETSI.CAdES.detached",
  );

  assert.equal(signatures.length, 2);

  for (const signature of signatures) {
    const [, firstLength, restStart, restLength] = signature.byteRange;
    const digest = createHash("sha256")
      .update(signedPdf.subarray(0, firstLength))
      .update(signedPdf.subarray(restStart, restStart + restLength))
      .digest();
    const checked = checkSignerSignature(signature.contents, digest, {
      level: "qualified",
    });

    assert.equal(checked.qualified, true);
  }

  // The record says how each signer signed.
  const signedEvents = await database.query<{
    metadata: { providerSignature?: Record<string, unknown> };
  }>(
    `select metadata from audit_events where envelope_id = $1 and event = 'signed' order by sequence`,
    [draft.envelopeId],
  );

  assert.equal(signedEvents.rows.length, 2);

  for (const [index, row] of signedEvents.rows.entries()) {
    assert.equal(row.metadata.providerSignature?.level, "qualified");
    assert.equal(row.metadata.providerSignature?.provider, "eID Easy");
    assert.equal(row.metadata.providerSignature?.method, "smart-id-signature");
    assert.match(
      String(row.metadata.providerSignature?.certificateSubject),
      index === 0 ? /Riley Recipient/ : /Casey Second/,
    );
  }

  assert.equal((await verifyAuditChain(draft.envelopeId, database)).ok, true);

  const detail = await getEnvelopeDetailDataForUser(
    draft.userId,
    draft.envelopeId,
    database,
  );

  assert.equal(
    detail?.signatureTypeLabel,
    "Qualified electronic signatures through eID Easy",
  );
  assert.ok(
    detail?.timeline.some(
      (item) =>
        item.description ===
        "Signed by Riley Recipient with a qualified electronic signature through eID Easy",
    ),
    JSON.stringify(detail?.timeline.map((item) => item.description)),
  );

  // Poppler finds both signatures valid, where it is installed.
  try {
    await run("pdfsig", ["-v"]);
  } catch {
    t.diagnostic("pdfsig is not installed; skipped the poppler check");
    return;
  }

  const file = path.join(storageDir, "signed.pdf");

  await writeFile(file, signedPdf);

  const { stdout } = await run("pdfsig", ["-nocert", file]).catch(
    (error: { stdout?: string }) => ({ stdout: error.stdout ?? "" }),
  );

  assert.equal(
    stdout.match(/Signature Validation: Signature is Valid\./g)?.length,
    2,
    stdout,
  );
});

test("a signer who does not finish at the provider can try again", async () => {
  const draft = await createDraft();

  await send(draft, "advanced");

  const token = await linkFor(draft.riley.id);

  standIns.state.signerCancels = true;

  try {
    const cancelled = await signAtProvider(token, draft.riley);

    await assert.rejects(
      cancelled.finish(),
      (error: unknown) =>
        error instanceof ProviderSigningError &&
        error.token === token &&
        error.problem !== "expired",
    );
  } finally {
    standIns.state.signerCancels = false;
  }

  const failed = await database.query<{ revision_key: string }>(
    `select revision_key from provider_signing_sessions where envelope_id = $1`,
    [draft.envelopeId],
  );

  assert.deepEqual(await sessionStates(draft.envelopeId), ["failed"]);
  assert.equal(await stored(failed.rows[0]!.revision_key), false);

  const signer = await database.query<{ status: string }>(
    `select status from signers where id = $1`,
    [draft.riley.id],
  );

  assert.equal(signer.rows[0]?.status, "notified");

  // A second try works, and a trip started before it can no longer finish.
  const abandoned = await signAtProvider(token, draft.riley);
  const retry = await signAtProvider(token, draft.riley);

  await assert.rejects(
    abandoned.finish(),
    (error: unknown) =>
      error instanceof ProviderSigningError && error.problem === "expired",
  );
  await retry.finish();

  assert.deepEqual(await sessionStates(draft.envelopeId), [
    "completed",
    "failed",
    "failed",
  ]);

  const envelope = await database.query<{ revision_key: string | null }>(
    `select revision_key from envelopes where id = $1`,
    [draft.envelopeId],
  );

  assert.ok(envelope.rows[0]?.revision_key);
});

test("a return while another is saving the signature leaves that one to finish", async () => {
  const draft = await createDraft();

  await send(draft, "advanced");

  const riley = await signAtProvider(
    await linkFor(draft.riley.id),
    draft.riley,
  );
  const sessionId = riley.query.get("state") ?? "";
  const session = await database.query<{ revision_key: string }>(
    `select revision_key from provider_signing_sessions where id = $1`,
    [sessionId],
  );

  // Another return claimed the session first and is saving it.
  await database.query(
    `update provider_signing_sessions set state = 'signing' where id = $1`,
    [sessionId],
  );

  await assert.rejects(
    riley.finish(),
    (error: unknown) =>
      error instanceof ProviderSigningError && error.problem === "expired",
  );
  assert.deepEqual(await sessionStates(draft.envelopeId), ["signing"]);
  assert.equal(await stored(session.rows[0]!.revision_key), true);
});

test("the next signer's turn starts when the signer is back from the provider", async () => {
  const draft = await createDraft();

  await send(draft, "advanced");

  const riley = await signAtProvider(
    await linkFor(draft.riley.id),
    draft.riley,
  );
  const left = await database.query<{ submitted_at: string }>(
    `select submitted_at from provider_signing_sessions where id = $1`,
    [riley.query.get("state") ?? ""],
  );
  const leftAt = Number(left.rows[0]!.submitted_at);

  // The signer takes a while at the provider.
  await new Promise((resolve) => setTimeout(resolve, 1100));

  const backAt = Math.floor(Date.now() / 1000);

  await riley.finish();

  const signers = await database.query<{
    id: string;
    last_notified_at: string | null;
    signed_at: string | null;
    turn_started_at: string | null;
  }>(
    `select id, signed_at, turn_started_at, last_notified_at from signers where envelope_id = $1`,
    [draft.envelopeId],
  );
  const rileyRow = signers.rows.find((row) => row.id === draft.riley.id)!;
  const caseyRow = signers.rows.find((row) => row.id === draft.casey.id)!;

  // Riley signed when the signed revision says, before leaving.
  assert.equal(Number(rileyRow.signed_at), leftAt);
  assert.ok(leftAt < backAt);
  // Casey's turn, and the invitation, start once Riley is back.
  assert.ok(Number(caseyRow.turn_started_at) >= backAt);
  assert.ok(Number(caseyRow.last_notified_at) >= backAt);
});

test("an ended session keeps no secrets, and the daily cleanup ends abandoned ones", async () => {
  const draft = await createDraft();

  await send(draft, "advanced");

  const token = await linkFor(draft.riley.id);
  // Riley goes to the provider and does not come back.
  const abandoned = await signAtProvider(token, draft.riley);
  const abandonedId = abandoned.query.get("state") ?? "";
  const session = async () =>
    (
      await database.query<{
        expires_at: string;
        revision_key: string;
        secret_data: string;
        state: string;
      }>(
        `select expires_at, revision_key, secret_data, state from provider_signing_sessions where id = $1`,
        [abandonedId],
      )
    ).rows[0]!;
  const before = await session();
  const expiresAt = Number(before.expires_at);

  // Until it expires, the cleanup leaves it alone.
  await runRetentionSweep({ database, now: expiresAt - 1, storageService });
  assert.equal((await session()).state, "pending");
  assert.equal(await stored(before.revision_key), true);

  const summary = await runRetentionSweep({
    database,
    now: expiresAt,
    storageService,
  });
  const after = await session();

  assert.ok(summary.providerSigningSessionsEnded >= 1);
  assert.equal(after.state, "failed");
  assert.equal(after.secret_data, "");
  assert.equal(await stored(before.revision_key), false);

  // A session that finishes keeps none either.
  const retry = await signAtProvider(token, draft.riley);

  await retry.finish();

  const rows = await database.query<{ secret_data: string; state: string }>(
    `select secret_data, state from provider_signing_sessions where envelope_id = $1`,
    [draft.envelopeId],
  );

  assert.deepEqual(
    rows.rows.map((row) => row.secret_data),
    ["", ""],
  );
});

test("two submissions by the last signer at once finish the envelope once, and keep its files", async () => {
  const draft = await createDraft();

  await send(draft, "simple");
  await submitSigningForToken(
    await linkFor(draft.riley.id),
    submissionFor(draft.riley),
    { database, storageService },
  );

  // Casey presses Finish twice.
  const caseyToken = await linkFor(draft.casey.id);
  const results = await Promise.allSettled(
    [1, 2].map(() =>
      submitSigningForToken(caseyToken, submissionFor(draft.casey), {
        database,
        storageService,
      }),
    ),
  );

  assert.deepEqual(results.map((result) => result.status).sort(), [
    "fulfilled",
    "rejected",
  ]);
  assert.ok(
    results.some(
      (result) =>
        result.status === "rejected" &&
        result.reason instanceof SigningMutationError,
    ),
  );

  const finished = (
    await database.query<{
      evidence_key: string;
      signed_pdf_key: string;
      status: string;
    }>(
      `select evidence_key, signed_pdf_key, status from envelopes where id = $1`,
      [draft.envelopeId],
    )
  ).rows[0]!;

  assert.equal(finished.status, "completed");

  // The submission that lost deleted none of the files the other saved.
  for (const key of [
    finished.signed_pdf_key,
    finished.evidence_key,
    getRecipientCertificateKey(finished.evidence_key),
  ]) {
    assert.equal(await stored(key), true, key);
  }
});

test("the last signature needs no second connection while it holds the envelope", async () => {
  // A pool of one connection: anything that needed another one while the
  // envelope is locked would wait for it, and give up after 3 seconds.
  const single = new pg.Pool({
    connectionString: (database as unknown as { options: pg.PoolConfig })
      .options.connectionString,
    connectionTimeoutMillis: 3000,
    max: 1,
  });
  const draft = await createDraft();
  // What the code reads without being handed a pool (the install's name,
  // the seal key) comes from this one too.
  const replaced = replaceDbPoolForTests(single);

  try {
    await send(draft, "simple");
    await submitSigningForToken(
      await linkFor(draft.riley.id),
      submissionFor(draft.riley),
      { database: single, storageService },
    );

    const caseyToken = await linkFor(draft.casey.id);

    // Nothing the seal reads from the database is cached.
    invalidateSettingsCache();
    resetSealIdentityCache();

    await submitSigningForToken(caseyToken, submissionFor(draft.casey), {
      database: single,
      storageService,
    });

    const finished = await database.query<{ status: string }>(
      `select status from envelopes where id = $1`,
      [draft.envelopeId],
    );

    assert.equal(finished.rows[0]!.status, "completed");
  } finally {
    replaceDbPoolForTests(replaced ?? database);
    await single.end();
  }
});

test("a revision the cleanup cannot delete is tried again, and the current one is kept", async () => {
  const draft = await createDraft();

  await send(draft, "advanced");

  const rileyToken = await linkFor(draft.riley.id);
  const abandoned = await signAtProvider(rileyToken, draft.riley);
  const sessionRow = async (id: string) =>
    (
      await database.query<{
        expires_at: string;
        revision_key: string;
        state: string;
      }>(
        `select expires_at, revision_key, state from provider_signing_sessions where id = $1`,
        [id],
      )
    ).rows[0]!;
  const abandonedId = abandoned.query.get("state") ?? "";
  const abandonedBefore = await sessionRow(abandonedId);
  const expiresAt = Number(abandonedBefore.expires_at);
  // Storage refuses to delete the abandoned session's revision, once.
  const failingStorage: StorageService = {
    ...storageService,
    deleteObject: async (key) => {
      if (key === abandonedBefore.revision_key) {
        throw new Error("Storage is unavailable.");
      }

      await storageService.deleteObject(key);
    },
  };

  await runRetentionSweep({
    database,
    now: expiresAt,
    storageService: failingStorage,
  });

  // Ended, but the revision and the key that finds it are both kept.
  assert.equal((await sessionRow(abandonedId)).state, "failed");
  assert.equal(
    (await sessionRow(abandonedId)).revision_key,
    abandonedBefore.revision_key,
  );
  assert.equal(await stored(abandonedBefore.revision_key), true);

  await runRetentionSweep({ database, now: expiresAt, storageService });

  assert.equal((await sessionRow(abandonedId)).revision_key, "");
  assert.equal(await stored(abandonedBefore.revision_key), false);

  // Riley and Casey sign. Riley's revision is deleted once Casey's replaces
  // it; here that delete is taken to have failed, so the file is back.
  const riley = await signAtProvider(rileyToken, draft.riley);

  await riley.finish();

  const rileyRevision = await sessionRow(riley.query.get("state") ?? "");
  const rileyBytes = (
    await storageService.getObject(rileyRevision.revision_key)
  ).body;
  const casey = await signAtProvider(
    await linkFor(draft.casey.id),
    draft.casey,
  );

  await casey.finish();
  await storageService.putObject({
    body: rileyBytes,
    contentType: "application/pdf",
    key: rileyRevision.revision_key,
  });

  const caseyRevision = await sessionRow(casey.query.get("state") ?? "");

  await runRetentionSweep({ database, now: expiresAt, storageService });

  // The replaced revision goes, the envelope's current one stays.
  assert.equal(
    (await sessionRow(riley.query.get("state") ?? "")).revision_key,
    "",
  );
  assert.equal(await stored(rileyRevision.revision_key), false);
  assert.equal(
    (await sessionRow(casey.query.get("state") ?? "")).revision_key,
    caseyRevision.revision_key,
  );
  assert.equal(await stored(caseyRevision.revision_key), true);
});

test("a certificate in someone else's name does not sign for the invited signer", async () => {
  const draft = await createDraft();

  await send(draft, "qualified");

  const token = await linkFor(draft.riley.id);
  // Someone holding Riley's link signs in at the provider as themselves.
  const other = await signAtProvider(token, draft.riley, {
    as: "Morgan Other",
  });

  await assert.rejects(
    other.finish(),
    (error: unknown) =>
      error instanceof ProviderSigningError &&
      error.problem === "name" &&
      error.token === token &&
      /Morgan Other/.test(error.message),
  );
  assert.deepEqual(await sessionStates(draft.envelopeId), ["failed"]);

  const signer = await database.query<{ status: string }>(
    `select status from signers where id = $1`,
    [draft.riley.id],
  );

  assert.equal(signer.rows[0]?.status, "notified");

  // Riley, in their own name, can still sign.
  await (await signAtProvider(token, draft.riley)).finish();
  assert.deepEqual(await sessionStates(draft.envelopeId), [
    "completed",
    "failed",
  ]);
});
