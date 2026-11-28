import { z } from "zod";

import { signingStepOf } from "./signing-steps.ts";
import { queryOne, type DbExecutor } from "./db/connection.ts";
import { autoFirmaCertificateFingerprint } from "./autofirma.ts";
import type { EnvSource } from "./utils/env.ts";

const fingerprint = z.string().regex(/^[a-f0-9]{64}$/);
// Better Auth may issue opaque alphanumeric IDs instead of UUIDs.
const accountId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);

const mixedPartiesSchema = z.strictObject({
  providerSignerId: z.string().uuid(),
  customerSignerId: z.string().uuid(),
  customerCertificateSha256: fingerprint.optional(),
});

export const mixedSigningOptInSchema = mixedPartiesSchema.extend({
  mode: z.literal("each-signer-chooses").optional(),
});

const mixedSigningPolicySchema = mixedPartiesSchema.extend({
  version: z.union([z.literal(2), z.literal(3)]),
  senderUserId: accountId,
  providerAccountEmail: z.email(),
  providerAccountName: z.string().min(1),
  providerCertificateSha256: fingerprint,
});

export type MixedSigningOptIn = z.infer<typeof mixedSigningOptInSchema>;
export type MixedSigningPolicy = z.infer<typeof mixedSigningPolicySchema>;
export type MixedSigningMethod = "certificate" | "simple";

export type MixedSigningAccountSession = { userId: string; sessionId: string };

export function configuredMixedProvider(env: EnvSource = process.env) {
  const userId = accountId.safeParse(env.MIXED_SIGNING_PROVIDER_USER_ID);
  const pin = autoFirmaCertificateFingerprint(env);
  return userId.success && pin ? { userId: userId.data, pin } : null;
}

export async function readMixedProviderAccount(
  database: DbExecutor,
  userId: string,
  lock = false,
) {
  return queryOne<{ email: string; name: string; verified: boolean }>(
    database,
    `SELECT email, name, "emailVerified" AS verified FROM public."user" WHERE id = $1 ${lock ? "FOR SHARE NOWAIT" : ""}`,
    [userId],
  );
}

export function normalizeMixedProviderIdentity(identity: {
  email: string;
  name?: string | null;
}) {
  return {
    email: identity.email.toLowerCase(),
    name: (identity.name ?? "").trim().normalize("NFC"),
  };
}

export function matchesMixedProviderIdentity(
  left: { email: string; name?: string | null },
  right: { email: string; name?: string | null },
) {
  const a = normalizeMixedProviderIdentity(left);
  const b = normalizeMixedProviderIdentity(right);
  return Boolean(a.name && a.email === b.email && a.name === b.name);
}

export async function allowMixedSigningWrites(tx: DbExecutor, version: 2 | 3) {
  await tx.query(
    `SELECT set_config('signudoc.mixed_signing_writer', $1, true)`,
    [String(version)],
  );
}

export function parseMixedSigningPolicy(value: unknown) {
  return mixedSigningPolicySchema.safeParse(value);
}

type Party = Parameters<typeof signingStepOf>[0] & {
  id?: string;
  email: string;
  role?: string | null;
};

export function matchesMixedSigningParties(
  signers: readonly Party[],
  policy: Pick<MixedSigningOptIn, "providerSignerId" | "customerSignerId">,
): boolean {
  if (
    signers.length !== 2 ||
    policy.providerSignerId === policy.customerSignerId
  ) {
    return false;
  }

  const first = signers.find(({ id }) => id === policy.providerSignerId);
  const second = signers.find(({ id }) => id === policy.customerSignerId);

  return Boolean(
    first &&
    second &&
    first.role === "signer" &&
    second.role === "signer" &&
    first.email.toLowerCase() !== second.email.toLowerCase() &&
    signingStepOf(first) < signingStepOf(second),
  );
}
