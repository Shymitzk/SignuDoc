import type { EnvSource } from "./utils/env.ts";

export const AUTOFIRMA_PATH = "/sign/autofirma";
export const AUTOFIRMA_SCRIPT_PATH = "/vendor/autofirma/autoscript.js";
export const AUTOFIRMA_PORTS = [56080, 56081, 56082, 56083, 56084] as const;

/** Platform compatibility only: the user agent is not proof of identity. */
export function isAutoFirmaDesktop(userAgent: string, mobile = false): boolean {
  return (
    !mobile &&
    /\bWindows NT\b/i.test(userAgent) &&
    /\bChrome\/[\d.]+/i.test(userAgent) &&
    !/\b(?:Mobile|Android|Windows Phone|OPR|SamsungBrowser)\b/i.test(userAgent)
  );
}

const statePattern = /^[A-Za-z0-9_-]{32}$/;
const digestPattern = /^[A-Za-z0-9+/]{43}=$/;
const sha256Pattern = /^[a-f0-9]{64}$/;
const base64Pattern = /^[A-Za-z0-9+/_-]+={0,2}$/;
const MAX_SIGNATURE_BYTES = 32 * 1024;
const MAX_ENCODED_SIGNATURE_BYTES = Math.ceil(MAX_SIGNATURE_BYTES / 3) * 4;

export function autoFirmaCertificateFingerprint(
  env: EnvSource = process.env,
): string | null {
  if (env.SIGNING_PROVIDER?.trim().toLowerCase() !== "autofirma") {
    return null;
  }

  const fingerprint = env.AUTOFIRMA_TEST_CERT_SHA256?.trim()
    .replaceAll(":", "")
    .toLowerCase();
  return fingerprint && sha256Pattern.test(fingerprint) ? fingerprint : null;
}

export function autoFirmaPageUrl(
  origin: string,
  state: string,
  digest: string,
): string {
  const page = new URL(AUTOFIRMA_PATH, origin);
  // Fragments are not sent to the web server or included in referrers.
  page.hash = new URLSearchParams({ state, digest }).toString();
  return page.toString();
}

export function parseAutoFirmaChallenge(fragment: string) {
  const params = new URLSearchParams(fragment.replace(/^#/, ""));
  const state = params.get("state");
  const digest = params.get("digest");
  const pin = params.get("pin");

  return state &&
    digest &&
    statePattern.test(state) &&
    digestPattern.test(digest) &&
    (pin === null || (pin.length === 64 && sha256Pattern.test(pin)))
    ? { state, digest, ...(pin === null ? {} : { pin }) }
    : null;
}

const MAX_CERTIFICATE_BYTES = 16 * 1024;
export function parseAutoFirmaSelectedCertificate(
  input: unknown,
): Buffer | null {
  if (
    typeof input !== "string" ||
    input.length > Math.ceil(MAX_CERTIFICATE_BYTES / 3) * 4 ||
    !base64Pattern.test(input)
  )
    return null;
  const encoded = input.replaceAll("-", "+").replaceAll("_", "/");
  const der = Buffer.from(encoded, "base64");
  const canonical = der.toString("base64");
  return der.length > 0 &&
    der.length <= MAX_CERTIFICATE_BYTES &&
    (encoded === canonical || encoded === canonical.replace(/=+$/, ""))
    ? der
    : null;
}

export function parseAutoFirmaCompletion(input: unknown) {
  if (typeof input !== "object" || input === null) {
    return null;
  }

  const { cms, state } = input as Record<string, unknown>;

  if (
    typeof state !== "string" ||
    !statePattern.test(state) ||
    typeof cms !== "string" ||
    cms.length > MAX_ENCODED_SIGNATURE_BYTES ||
    !base64Pattern.test(cms)
  ) {
    return null;
  }

  const encoded = cms
    .replaceAll("-", "+")
    .replaceAll("_", "/")
    .replace(/=+$/, "");
  const signature = Buffer.from(encoded, "base64");

  if (
    signature.length === 0 ||
    signature.length > MAX_SIGNATURE_BYTES ||
    signature.toString("base64").replace(/=+$/, "") !== encoded
  ) {
    return null;
  }

  return { cms: signature, state };
}
