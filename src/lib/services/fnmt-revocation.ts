import { readLimitedBody } from "../utils/limited-body.ts";

const FNMT_ORIGIN = "https://www.cert.fnmt.es";
const MAX_CRL_BYTES = 1024 * 1024;
const CRL_TIMEOUT_MS = 4_000;

export const FNMT_ARL_URL = `${FNMT_ORIGIN}/crls/ARLFNMTRCM.crl`;

// §3.15 of the FNMT RSA Citizen profile. Extract a canonical partition
// identifier from the signed HTTP CDP; never request the URI itself.
export function fnmtCitizenPartition(uri: string): string | undefined {
  const match =
    /^http:\/\/www\.cert\.fnmt\.es\/crlsacusu\/CRLU(0|[1-9][0-9]{0,9})\.crl$/.exec(
      uri,
    );
  return match?.[0] === uri ? match[1] : undefined;
}

export class FnmtRevocationUnavailableError extends Error {
  constructor() {
    super("FNMT revocation information could not be retrieved.");
  }
}

// Next may evaluate route bundles separately in the same process.
const processScope = globalThis as typeof globalThis & {
  signudocFnmtRevocationLimits?: { active: number };
};
const limits = (processScope.signudocFnmtRevocationLimits ??= { active: 0 });

/** No queues or fallback; bound the whole validation, including OpenSSL. */
export async function withFnmtValidation<T>(
  verify: () => Promise<T>,
): Promise<T> {
  if (limits.active >= 4) throw new FnmtRevocationUnavailableError();
  limits.active++;
  try {
    return await verify();
  } finally {
    limits.active--;
  }
}

// The caller supplies a partition only after the pinned issuer, subject and
// strict chain have been checked. Undefined can only select the fixed root ARL.
export async function fetchFnmtCrl(partition?: string): Promise<Buffer> {
  const canonical =
    partition === undefined ||
    /^(0|[1-9][0-9]{0,9})$/.exec(partition)?.[0] === partition;
  if (!canonical) throw new FnmtRevocationUnavailableError();
  const url =
    partition === undefined
      ? FNMT_ARL_URL
      : `${FNMT_ORIGIN}/crlsacusu/CRLU${partition}.crl`;
  try {
    const response = await fetch(url, {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(CRL_TIMEOUT_MS),
    });
    if (response.status !== 200 || response.redirected) {
      void response.body?.cancel().catch(() => undefined);
      throw new Error();
    }
    const body = await readLimitedBody(response, MAX_CRL_BYTES);
    if (!body?.length) throw new Error();
    return Buffer.from(body);
  } catch {
    // Do not attach the URI or transport exception to application errors.
    throw new FnmtRevocationUnavailableError();
  }
}
