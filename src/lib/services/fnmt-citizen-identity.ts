import { isSpanishIdentity } from "../spanish-identity.ts";
import {
  children,
  contentBytes,
  expectTag,
  readOid,
  readTlv,
  TAG,
  type Tlv,
} from "./der.ts";
import type { Certificate } from "./pdf-ltv.ts";

// FNMT-RCM Perfiles Certificados Ciudadanos v2.6, §3 (not G2, §5).
// Official intermediate: https://www.cert.fnmt.es/certs/ACUSU.crt
export const FNMT_USUARIOS_SHA256 =
  "601293ca20b09a03295d196256c6953ff9eba811db8e3ce140413c1bffe9a869";

// The FNMT profile documents the URL pattern, not an exhaustive inventory.
// A valid bundle for the first signer does not prove coverage for an unknown
// recipient. Do not provide an env override for this missing trust input.
// See docs/autofirma-mixed.md for what is required to replace this gate.
export function fnmtCitizenCrlCoverageCertified(): boolean {
  return false;
}

const FNMT_CITIZEN = "1.3.6.1.4.1.5734.3.10.1";
const QCP_N = "0.4.0.194112.1.0";
const PRINTABLE_STRING = 0x13;

/** Only call for a leaf verified against the pinned FNMT issuer and PKI policy. */
export function readFnmtCitizenIdentity(
  leaf: Certificate,
  policies: Tlv | undefined,
): string | null {
  if (!policies || leaf.x509.publicKey.asymmetricKeyType !== "rsa") return null;
  const { der, subjectName } = leaf;
  const sequence = expectTag(
    readTlv(der, policies.contentStart, policies.end),
    TAG.sequence,
    "certificate policies",
  );
  if (sequence.end !== policies.end) return null;
  const oids = children(der, sequence).map((item) => {
    const [oid, qualifiers, ...extra] = children(
      der,
      expectTag(item, TAG.sequence, "certificate policy"),
    );
    return !oid ||
      extra.length ||
      (qualifiers && qualifiers.tag !== TAG.sequence)
      ? null
      : readOid(der, oid);
  });
  if (
    oids.length !== 2 ||
    !oids.includes(FNMT_CITIZEN) ||
    !oids.includes(QCP_N)
  )
    return null;

  let identity: string | undefined;
  let country = false;
  const subject = expectTag(
    readTlv(subjectName),
    TAG.sequence,
    "certificate subject",
  );
  for (const rdn of children(subjectName, subject)) {
    const attributes = children(
      subjectName,
      expectTag(rdn, TAG.set, "subject RDN"),
    );
    for (const attribute of attributes) {
      const [oid, value, ...extra] = children(
        subjectName,
        expectTag(attribute, TAG.sequence, "subject attribute"),
      );
      if (!oid || !value || extra.length) return null;
      const id = readOid(subjectName, oid);
      if (id !== "2.5.4.5" && id !== "2.5.4.6") continue;
      if (attributes.length !== 1 || value.tag !== PRINTABLE_STRING)
        return null;
      const text = contentBytes(subjectName, value).toString("latin1");
      if (id === "2.5.4.6") {
        if (country || text !== "ES") return null;
        country = true;
      } else {
        if (
          identity ||
          !text.startsWith("IDCES-") ||
          !isSpanishIdentity(text.slice(6))
        )
          return null;
        identity = text.slice(6);
      }
    }
  }
  return country ? (identity ?? null) : null;
}
