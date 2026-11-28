import { z } from "zod";

import { signingStepOf } from "./signing-steps.ts";
import { queryOne, type DbExecutor } from "./db/connection.ts";
import { autoFirmaCertificateFingerprint } from "./autofirma.ts";
import { isSpanishIdentity } from "./spanish-identity.ts";
import type { EnvSource } from "./utils/env.ts";

const fingerprint = z.string().regex(/^[a-f0-9]{64}$/);
// Better Auth may issue opaque alphanumeric IDs instead of UUIDs.
const accountId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);

const mixedPartiesSchema = z.strictObject({
  providerSignerId: z.string().uuid(),
  customerSignerId: z.string().uuid(),
  customerCertificateSha256: fingerprint.optional(),
});

export const mixedSigningOptInSchema = mixedPartiesSchema
  .extend({
    mode: z.enum(["each-signer-chooses", "verified-recipient"]).optional(),
    customerIdentity: z
      .strictObject({
        spanishId: z
          .string()
          .refine(isSpanishIdentity, "Invalid DNI/NIE format or checksum."),
        verifiedBySender: z.literal(true),
      })
      .optional(),
  })
  .refine(
    (value) =>
      value.mode === "verified-recipient"
        ? Boolean(value.customerIdentity) && !value.customerCertificateSha256
        : !value.customerIdentity,
    {
      message:
        "Use a verified DNI/NIE only in verified-recipient mode, without a fingerprint.",
    },
  );

const mixedSigningPolicySchema = mixedPartiesSchema
  .extend({
    version: z.union([z.literal(2), z.literal(3), z.literal(4)]),
    customerIdentityCommitment: fingerprint.optional(),
    senderUserId: accountId,
    providerAccountEmail: z.email(),
    providerAccountName: z.string().min(1),
    providerCertificateSha256: fingerprint,
  })
  .refine((value) =>
    value.version === 4
      ? Boolean(value.customerIdentityCommitment) &&
        !value.customerCertificateSha256
      : !value.customerIdentityCommitment,
  );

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

export async function allowMixedSigningWrites(
  tx: DbExecutor,
  version: 2 | 3 | 4,
) {
  await tx.query(
    `SELECT set_config('signudoc.mixed_signing_writer', $1, true)`,
    [String(version)],
  );
}

export function parseMixedSigningPolicy(value: unknown) {
  return mixedSigningPolicySchema.safeParse(value);
}

export function mixedSigningHasChoice(policy?: MixedSigningPolicy): boolean {
  return policy?.version === 3 || policy?.version === 4;
}

export function hasMixedCustomerCertificate(
  policy: MixedSigningPolicy,
): boolean {
  return Boolean(
    policy.customerCertificateSha256 || policy.customerIdentityCommitment,
  );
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
