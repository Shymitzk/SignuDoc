import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { devNull, tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";

import {
  matchesMixedIdentity,
  mixedIdentityKey,
  type IdentityScope,
} from "../mixed-identity.ts";
import {
  FNMT_ROOT_SHA256,
  FNMT_USUARIOS_SHA256,
  readFnmtCitizenIdentity,
} from "./fnmt-citizen-identity.ts";
import {
  fetchFnmtCrl,
  fnmtCitizenPartition,
  FnmtRevocationUnavailableError,
  withFnmtValidation,
} from "./fnmt-revocation.ts";
import { readEnv, type EnvSource } from "../utils/env.ts";
import {
  children,
  contentBytes,
  contextTag,
  expectTag,
  readOid,
  readTime,
  readTlv,
  TAG,
  type Tlv,
} from "./der.ts";
import { isSelfSigned, parseCertificate, type Certificate } from "./pdf-ltv.ts";

const DOCUMENT_SIGNING_EKUS = [
  "1.3.6.1.5.5.7.3.36", // id-kp-documentSigning (RFC 9336)
  "1.3.6.1.4.1.311.10.3.12", // Microsoft Document Signing (also used by FNMT)
];
const FRESHEST_CRL = "2.5.29.46";

export class MixedCertificatePolicyError extends Error {
  constructor() {
    super(
      "The customer's certificate could not be validated for mixed signing.",
    );
    this.name = "MixedCertificatePolicyError";
  }
}

function requireValid(value: unknown): asserts value {
  if (!value) throw new MixedCertificatePolicyError();
}

function extensions(bytes: Buffer, wrapper: Tlv | undefined) {
  const result = new Map<string, Tlv>();
  if (wrapper) {
    const [sequence] = children(bytes, wrapper);
    for (const extension of children(
      bytes,
      expectTag(sequence, TAG.sequence, "extensions"),
    )) {
      const fields = children(bytes, extension);
      const oid = readOid(bytes, fields[0]!);
      requireValid(!result.has(oid));
      result.set(
        oid,
        expectTag(fields.at(-1), TAG.octetString, "an extension value"),
      );
    }
  }
  return result;
}

function assertCertificateUse(certificate: Certificate, ca: boolean) {
  const { der, x509 } = certificate;
  requireValid(x509.ca === ca);
  const [tbs] = children(der, readTlv(der));
  const ext = extensions(
    der,
    children(der, tbs!).find((item) => item.tag === contextTag(3)),
  );
  requireValid(!ext.has(FRESHEST_CRL));
  const distribution = ext.get("2.5.29.31");
  if (distribution) {
    const points = expectTag(
      readTlv(der, distribution.contentStart, distribution.end),
      TAG.sequence,
      "distribution points",
    );
    requireValid(points.end === distribution.end);
    for (const point of children(der, points)) {
      // Only direct distribution points, without a subset of reasons.
      requireValid(
        children(der, point).every((field) => field.tag === contextTag(0)),
      );
    }
  }
  // EKU, when present, must explicitly permit document signing. This applies
  // to configured issuers too: OpenSSL has no document-signing purpose.
  if (ext.has("2.5.29.37")) {
    requireValid(
      DOCUMENT_SIGNING_EKUS.some((oid) => x509.keyUsage?.includes(oid)),
    );
  }
  if (!ca) {
    const ku = ext.get("2.5.29.15");
    requireValid(ku);
    const bits = expectTag(
      readTlv(der, ku.contentStart, ku.end),
      TAG.bitString,
      "key usage",
    );
    const usage = contentBytes(der, bits);
    const [unused, first] = usage;
    // digitalSignature or contentCommitment; never keyCertSign or cRLSign.
    requireValid(
      bits.end === ku.end &&
        unused !== undefined &&
        unused <= 7 &&
        ((usage.at(-1) ?? 0) & ((1 << unused) - 1)) === 0 &&
        first !== undefined &&
        (first & 0xc0) !== 0 &&
        (first & 0x06) === 0,
    );
  }
}

function readCurrentCrl(der: Buffer, now: number) {
  const outer = expectTag(readTlv(der), TAG.sequence, "a CRL");
  requireValid(outer.end === der.length);
  const [tbs] = children(der, outer);
  const fields = children(der, tbs!);
  const offset = fields[0]?.tag === TAG.integer ? 1 : 0;
  const thisUpdate = readTime(der, fields[offset + 2]!).getTime();
  const nextUpdate = readTime(der, fields[offset + 3]!).getTime();
  requireValid(thisUpdate <= now && now < nextUpdate);
  const ext = extensions(
    der,
    fields.slice(offset + 4).find((item) => item.tag === contextTag(0)),
  );
  requireValid(!ext.has(FRESHEST_CRL) && !ext.has("2.5.29.27"));
  const issuer = expectTag(fields[offset + 1], TAG.sequence, "a CRL issuer");
  return {
    der,
    issuer: der.subarray(issuer.start, issuer.end),
    idp: ext.get("2.5.29.28"),
  };
}

function assertCrlScope(
  { der, idp }: ReturnType<typeof readCurrentCrl>,
  target: Certificate,
  signedHttpCdp?: string,
) {
  if (!idp) {
    requireValid(!signedHttpCdp);
    return;
  }
  const point = expectTag(
    readTlv(der, idp.contentStart, idp.end),
    TAG.sequence,
    "an issuing distribution point",
  );
  requireValid(point.end === idp.end);
  let foundPartition = false;
  let previous = -1;
  for (const field of children(der, point)) {
    const number = field.tag & 0x1f;
    requireValid(number > previous);
    previous = number;
    if (field.tag === contextTag(0)) {
      const [name, ...extra] = children(der, field);
      requireValid(name?.tag === contextTag(0) && extra.length === 0);
      const uris = children(der, name);
      requireValid(uris.every((uri) => uri.tag === contextTag(6, false)));
      const names = uris.map((uri) =>
        contentBytes(der, uri).toString("latin1"),
      );
      if (signedHttpCdp) {
        requireValid(
          names.filter((name) => /^https?:/i.test(name)).length === 1,
        );
        requireValid(names.includes(signedHttpCdp));
        foundPartition = true;
      } else {
        requireValid(names.some((name) => target.crlUrls.includes(name)));
      }
    } else {
      // Only the applicable certificate kind is allowed. Never accept a CRL
      // limited by reasons, indirect CRLs, or attribute certificate CRLs.
      requireValid(
        field.tag === contextTag(target.x509.ca ? 2 : 1, false) &&
          contentBytes(der, field).equals(Buffer.of(0xff)),
      );
    }
  }
  requireValid(!signedHttpCdp || foundPartition);
}

function fnmtLeafCdp(der: Buffer, distribution: Tlv | undefined) {
  requireValid(distribution);
  const points = expectTag(
    readTlv(der, distribution.contentStart, distribution.end),
    TAG.sequence,
    "FNMT distribution points",
  );
  requireValid(points.end === distribution.end);
  const names = children(der, points).flatMap((point) => {
    const [field, ...otherFields] = children(
      der,
      expectTag(point, TAG.sequence, "a distribution point"),
    );
    requireValid(field?.tag === contextTag(0) && !otherFields.length);
    const [fullName, ...otherNames] = children(der, field);
    requireValid(fullName?.tag === contextTag(0) && !otherNames.length);
    const uris = children(der, fullName);
    requireValid(
      uris.length && uris.every((uri) => uri.tag === contextTag(6, false)),
    );
    return uris.map((uri) => contentBytes(der, uri).toString("latin1"));
  });
  const http = names.filter((name) => !name.startsWith("ldap://"));
  requireValid(http.length === 1);
  const cdp = http[0]!;
  const partition = fnmtCitizenPartition(cdp);
  requireValid(partition !== undefined);
  return { cdp, partition };
}

function issuedBy(target: Certificate, issuer: Certificate): boolean {
  return (
    target.issuerName.equals(issuer.subjectName) &&
    target.x509.checkIssued(issuer.x509) &&
    target.x509.verify(issuer.x509.publicKey)
  );
}

function localPath(value: string | undefined): string {
  requireValid(value && isAbsolute(value) && !/^[\\/]{2}/.test(value));
  return value;
}

async function readPemBundle(path: string, label: "CERTIFICATE" | "X509 CRL") {
  const pem = await readFile(path, "utf8");
  const block = new RegExp(
    `-----BEGIN ${label}-----([A-Za-z0-9+/=\\s]+)-----END ${label}-----`,
    "g",
  );
  const parts = [...pem.matchAll(block)];
  requireValid(parts.length > 0 && !pem.replace(block, "").trim());
  return parts.map(([, body]) => {
    const base64 = body!.replace(/\s/g, "");
    const der = Buffer.from(base64, "base64");
    requireValid(
      der.toString("base64") === base64 &&
        expectTag(readTlv(der), TAG.sequence, "a PEM payload").end ===
          der.length,
    );
    return der;
  });
}

function toPem(label: string, bytes: Buffer): string {
  const lines = bytes
    .toString("base64")
    .match(/.{1,64}/g)!
    .join("\n");
  return `-----BEGIN ${label}-----\n${lines}\n-----END ${label}-----\n`;
}

function verifyWithOpenSsl(executable: string, args: string[], leaf: string) {
  return new Promise<void>((resolve, reject) => {
    const child = execFile(
      executable,
      args,
      {
        env: { NODE_ENV: "production", OPENSSL_CONF: devNull, LC_ALL: "C" },
        encoding: "utf8",
        timeout: 5_000,
        maxBuffer: 16 * 1024,
        killSignal: "SIGKILL",
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        // Do not attach child output, paths, or certificate details to errors.
        if (error || stderr.trim() || stdout.trim() !== "stdin: OK")
          reject(new MixedCertificatePolicyError());
        else resolve();
      },
    );
    child.stdin?.on("error", () => reject(new MixedCertificatePolicyError()));
    child.stdin?.end(leaf);
  });
}

async function loadMixedCertificateConfiguration(
  env: EnvSource,
  identity = false,
) {
  const executable = localPath(readEnv(env, "MIXED_CERTIFICATE_OPENSSL_PATH"));
  const rootsPath = localPath(
    readEnv(env, "MIXED_CERTIFICATE_TRUST_ROOTS_PATH"),
  );
  const intermediatesPath = readEnv(
    env,
    "MIXED_CERTIFICATE_INTERMEDIATES_PATH",
  );
  const crlsPath = identity
    ? null
    : localPath(readEnv(env, "MIXED_CERTIFICATE_CRLS_PATH"));
  const [roots, intermediates, crls] = await Promise.all([
    readPemBundle(rootsPath, "CERTIFICATE"),
    intermediatesPath
      ? readPemBundle(localPath(intermediatesPath), "CERTIFICATE")
      : [],
    crlsPath ? readPemBundle(crlsPath, "X509 CRL") : [],
    access(executable, constants.X_OK),
  ]);
  requireValid(roots.length === 1 && intermediates.length <= 1);
  const root = parseCertificate(roots[0]!);
  assertCertificateUse(root, true);
  requireValid(isSelfSigned(root));

  const intermediate = intermediates[0] && parseCertificate(intermediates[0]);
  if (intermediate) {
    assertCertificateUse(intermediate, true);
    requireValid(
      !intermediate.subjectName.equals(root.subjectName) &&
        !isSelfSigned(intermediate) &&
        issuedBy(intermediate, root),
    );
  }
  if (identity)
    requireValid(
      root.fingerprint === FNMT_ROOT_SHA256 &&
        intermediate?.fingerprint === FNMT_USUARIOS_SHA256,
    );
  const now = Date.now();
  const lists = crls.map((der) => readCurrentCrl(der, now));
  const issuers = intermediate ? [root, intermediate] : [root];
  if (!identity) {
    requireValid(lists.length === issuers.length);
    for (const issuer of issuers) {
      requireValid(
        lists.filter((list) => list.issuer.equals(issuer.subjectName))
          .length === 1,
      );
    }
  }
  return { executable, root, intermediate, lists, now };
}

/** Checks operator-supplied prerequisites before the certificate choice is fixed.
 * Leaf identity, chain and revocation are still verified on return. */
export async function assertMixedCertificateConfiguration(env: EnvSource) {
  await loadMixedCertificateConfiguration(env);
}

/**
 * Call with the leaf from checkSignerSignature and the SHA-256 of the public
 * certificate's DER (64 hex digits), bound to the invitation before sending.
 *
 * Opt-in: configure absolute, operator-controlled paths to OpenSSL 3.x
 * (MIXED_CERTIFICATE_OPENSSL_PATH), one PEM root (MIXED_CERTIFICATE_TRUST_ROOTS_PATH),
 * zero or one PEM intermediate (MIXED_CERTIFICATE_INTERMEDIATES_PATH), and PEM CRLs
 * (MIXED_CERTIFICATE_CRLS_PATH). Keep the CRL bundle atomically refreshed with
 * the latest full, direct CRL for each non-anchor certificate's issuer and
 * distribution point. No system anchors, CMS-supplied issuers, network
 * lookups, or LTV evidence are used.
 */
type PinBinding = { certificateSha256: string; identityProfile?: boolean };
type RecipientBinding = {
  scope: IdentityScope;
  commitment: string;
  excludedFingerprint: string;
};
type CertificateBinding = PinBinding | RecipientBinding;

// The proof is in-memory only, bound to the validated CMS leaf and policy.
// A JSON payload or a future caller constructing completion metadata cannot
// make one just by knowing the persisted commitment.
declare const recipientProofBrand: unique symbol;
export type VerifiedMixedRecipient = { readonly [recipientProofBrand]: true };
const verifiedRecipients = new WeakMap<
  VerifiedMixedRecipient,
  {
    scope: IdentityScope;
    commitment: string;
    fingerprint: string;
  }
>();

// Public certificate selection is not proof of possession and never creates
// the proof consumed by submitSigningForToken.
export async function assertMixedRecipientPreselection(
  certificate: Certificate,
  expected: RecipientBinding,
  env: EnvSource = process.env,
): Promise<void> {
  await validateMixedCertificate(certificate, expected, env);
}

export async function verifyMixedRecipientCertificate(
  certificate: Certificate,
  expected: RecipientBinding,
  env: EnvSource = process.env,
): Promise<VerifiedMixedRecipient> {
  await validateMixedCertificate(certificate, expected, env);
  const proof = Object.freeze({}) as VerifiedMixedRecipient;
  verifiedRecipients.set(proof, {
    scope: { ...expected.scope },
    commitment: expected.commitment,
    fingerprint: createHash("sha256").update(certificate.der).digest("hex"),
  });
  return proof;
}

export function matchesVerifiedMixedRecipient(
  proof: VerifiedMixedRecipient | undefined,
  scope: IdentityScope,
  commitment: string,
  fingerprint: string,
): boolean {
  const verified = proof && verifiedRecipients.get(proof);
  return Boolean(
    verified &&
    verified.scope.envelopeId === scope.envelopeId &&
    verified.scope.signerId === scope.signerId &&
    verified.commitment === commitment &&
    verified.fingerprint === fingerprint,
  );
}

export async function assertMixedCustomerCertificate(
  certificate: Certificate,
  expected: PinBinding,
  env: EnvSource = process.env,
): Promise<void> {
  await validateMixedCertificate(certificate, expected, env);
}

// At issuance, compare the independently configured first signer's actual
// subject ID too, so even a rollover certificate of that person is excluded.
export async function readMixedProviderSpanishId(
  pin: string,
  env: EnvSource = process.env,
): Promise<string> {
  try {
    const path = localPath(readEnv(env, "MIXED_IDENTITY_PROVIDER_CERT_PATH"));
    const [der, ...rest] = await readPemBundle(path, "CERTIFICATE");
    requireValid(der && !rest.length);
    const identity = await validateMixedCertificate(
      parseCertificate(der),
      { certificateSha256: pin, identityProfile: true },
      env,
    );
    requireValid(identity);
    return identity;
  } catch {
    throw new MixedCertificatePolicyError();
  }
}

async function validateMixedCertificate(
  certificate: Certificate,
  expected: CertificateBinding,
  env: EnvSource,
): Promise<string | null> {
  try {
    const identityProfile =
      "commitment" in expected || expected.identityProfile === true;
    const leaf = parseCertificate(certificate.der);
    requireValid(!isSelfSigned(leaf));
    if ("certificateSha256" in expected) {
      const pin = expected.certificateSha256;
      requireValid(
        typeof pin === "string" &&
          pin.length === 64 &&
          /^[a-f\d]+$/i.test(pin) &&
          leaf.fingerprint === pin.toLowerCase(),
      );
    } else {
      requireValid(leaf.fingerprint !== expected.excludedFingerprint);
    }
    assertCertificateUse(leaf, false);

    const verify = async () => {
      const { executable, root, intermediate, lists, now } =
        await loadMixedCertificateConfiguration(env, identityProfile);
      if (intermediate) requireValid(!issuedBy(leaf, root));
      requireValid(issuedBy(leaf, intermediate ?? root));
      let id: string | null = null;
      let distribution: Tlv | undefined;
      if (identityProfile) {
        const [tbs] = children(leaf.der, readTlv(leaf.der));
        const ext = extensions(
          leaf.der,
          children(leaf.der, tbs!).find((field) => field.tag === contextTag(3)),
        );
        id = readFnmtCitizenIdentity(leaf, ext.get("2.5.29.32"));
        requireValid(id);
        if ("commitment" in expected) {
          const key = mixedIdentityKey(env);
          requireValid(
            key &&
              matchesMixedIdentity(
                key,
                expected.scope,
                id,
                expected.commitment,
              ),
          );
        }
        distribution = ext.get("2.5.29.31");
      }
      const targets = intermediate
        ? [
            { target: intermediate, issuer: root },
            { target: leaf, issuer: intermediate },
          ]
        : [{ target: leaf, issuer: root }];
      // Give OpenSSL exactly the material just checked, even if the operator
      // replaces the source bundle concurrently. The customer's leaf uses stdin.
      const dir = await mkdtemp(join(tmpdir(), "signudoc-mixed-cert-"));
      try {
        const auth = join(dir, "roots.pem");
        const chain = join(dir, "intermediates.pem");
        const revocation = join(dir, "crl.pem");
        await writeFile(auth, toPem("CERTIFICATE", root.der), { mode: 0o600 });
        if (intermediate)
          await writeFile(chain, toPem("CERTIFICATE", intermediate.der), {
            mode: 0o600,
          });
        const verifyTarget = (
          target: Certificate,
          issuer: Certificate,
          crl: boolean,
          at: number,
        ) =>
          verifyWithOpenSsl(
            executable,
            [
              "verify",
              "-no-CAfile",
              "-no-CApath",
              "-no-CAstore",
              "-trusted",
              auth,
              ...(issuer === intermediate
                ? ["-untrusted", chain, "-verify_depth", "1"]
                : ["-verify_depth", "0"]),
              ...(crl ? ["-CRLfile", revocation, "-crl_check"] : []),
              "-x509_strict",
              "-check_ss_sig",
              "-auth_level",
              "2",
              "-attime",
              String(Math.floor(at / 1000)),
            ],
            toPem("CERTIFICATE", target.der),
          );
        if (identityProfile) {
          requireValid(intermediate);
          // Strict path/validity checks before trusting the signed CDP for egress.
          await verifyTarget(leaf, intermediate, false, now);
          const { cdp, partition } = fnmtLeafCdp(leaf.der, distribution);
          const arl = await fetchFnmtCrl();
          // Check intermediate revocation before requesting the leaf partition.
          const rootList = readCurrentCrl(arl, Date.now());
          requireValid(rootList.issuer.equals(root.subjectName));
          assertCrlScope(rootList, intermediate);
          await writeFile(revocation, toPem("X509 CRL", arl), { mode: 0o600 });
          await verifyTarget(intermediate, root, true, Date.now());
          const leafList = await fetchFnmtCrl(partition);
          const current = Date.now();
          readCurrentCrl(arl, current);
          const applicable = readCurrentCrl(leafList, current);
          requireValid(applicable.issuer.equals(intermediate.subjectName));
          assertCrlScope(applicable, leaf, cdp);
          await writeFile(revocation, toPem("X509 CRL", leafList), {
            mode: 0o600,
          });
          await verifyTarget(leaf, intermediate, true, current);
          return id;
        }
        // Each invocation checks revocation and validates the chain to the root,
        // but -crl_check checks only the supplied target, never the trust anchor.
        // OpenSSL also enforces the signed CRL issuer, scope and distribution point.
        for (const { target, issuer } of targets) {
          const matches = lists.filter((list) =>
            list.issuer.equals(issuer.subjectName),
          );
          requireValid(matches.length === 1);
          const list = matches[0]!;
          assertCrlScope(list, target);
          await writeFile(revocation, toPem("X509 CRL", list.der), {
            mode: 0o600,
          });
          await verifyTarget(target, issuer, true, now);
        }
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
      return null;
    };
    return await (identityProfile ? withFnmtValidation(verify) : verify());
  } catch (error) {
    if (error instanceof FnmtRevocationUnavailableError) throw error;
    throw new MixedCertificatePolicyError();
  }
}
