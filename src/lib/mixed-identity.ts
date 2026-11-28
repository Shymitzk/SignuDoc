import { createHmac, timingSafeEqual } from "node:crypto";

import type { EnvSource } from "./utils/env.ts";

export function mixedIdentityKey(env: EnvSource = process.env): Buffer | null {
  const value = env.MIXED_IDENTITY_HMAC_KEY;
  return value?.length === 64 && /^[a-f0-9]+$/.test(value)
    ? Buffer.from(value, "hex")
    : null;
}

export type IdentityScope = { envelopeId: string; signerId: string };

export function commitMixedIdentity(
  key: Buffer,
  scope: IdentityScope,
  id: string,
): string {
  return createHmac("sha256", key)
    .update(
      JSON.stringify([
        "signudoc/mixed-recipient/identity/v1",
        scope.envelopeId,
        scope.signerId,
        id,
      ]),
    )
    .digest("hex");
}

export function matchesMixedIdentity(
  key: Buffer,
  scope: IdentityScope,
  id: string,
  commitment: string,
): boolean {
  const expected = Buffer.from(commitMixedIdentity(key, scope, id), "hex");
  const actual = Buffer.from(commitment, "hex");
  return actual.length === expected.length && timingSafeEqual(expected, actual);
}

export function mixedIdentityRequestDigest(
  key: Buffer,
  route: string,
  body: string,
): string {
  return createHmac("sha256", key)
    .update(
      JSON.stringify([
        "signudoc/mixed-recipient/api-idempotency/v1",
        route,
        body,
      ]),
    )
    .digest("hex");
}
