import assert from "node:assert/strict";
import { test } from "node:test";

import {
  commitMixedIdentity,
  matchesMixedIdentity,
  mixedIdentityKey,
  mixedIdentityRequestDigest,
} from "./mixed-identity.ts";
import {
  mixedSigningOptInSchema,
  parseMixedSigningPolicy,
} from "./mixed-signing.ts";

const scope = {
  envelopeId: "8da4bc4c-aaf2-4ab4-ac17-4b33e801a67a",
  signerId: "83fc9196-94cb-465f-9024-ec64906bb920",
};
const parties = {
  providerSignerId: "0779073e-d01a-4179-beb8-1517e7c05369",
  customerSignerId: scope.signerId,
};
const key = Buffer.alloc(32, 1);
const verified = { spanishId: "00000000T", verifiedBySender: true };

test("verified recipient is explicit, requires sender verification and cannot combine with a pin", () => {
  const optIn = {
    ...parties,
    mode: "verified-recipient",
    customerIdentity: verified,
  };
  const accepts = (input: unknown) =>
    mixedSigningOptInSchema.safeParse(input).success;
  assert.ok(accepts(optIn));
  for (const input of [
    { ...optIn, customerIdentity: undefined },
    { ...optIn, customerCertificateSha256: "f".repeat(64) },
    { ...optIn, mode: undefined },
    { ...optIn, mode: "each-signer-chooses" },
    { ...optIn, customerIdentity: { ...verified, verifiedBySender: false } },
    ...[
      "00000000R",
      " 00000000T",
      "00000000t",
      "00000000T\n",
      "IDCES-00000000T",
      "Q2826004J",
    ].map((spanishId) => ({
      ...optIn,
      customerIdentity: { ...verified, spanishId },
    })),
  ])
    assert.ok(!accepts(input));
  assert.ok(
    accepts({
      ...optIn,
      customerIdentity: { ...verified, spanishId: "X0000000T" },
    }),
  );
  assert.ok(accepts({ ...parties, customerCertificateSha256: "f".repeat(64) }));
});

test("the v4 persisted policy accepts only a commitment, not a raw ID or a pin", () => {
  const legacy = {
    ...parties,
    providerCertificateSha256: "e".repeat(64),
    senderUserId: "sender",
    providerAccountEmail: "sender@example.test",
    providerAccountName: "Sender",
  };
  const policy = {
    ...legacy,
    version: 4,
    customerIdentityCommitment: commitMixedIdentity(
      key,
      scope,
      verified.spanishId,
    ),
  };
  const accepts = (value: unknown) => parseMixedSigningPolicy(value).success;
  assert.ok(accepts(policy));
  assert.ok(accepts({ ...legacy, version: 2 }));
  assert.ok(
    accepts({
      ...legacy,
      version: 3,
      customerCertificateSha256: "f".repeat(64),
    }),
  );
  for (const invalid of [
    { ...policy, version: 3 },
    { ...policy, customerIdentity: verified },
    { ...policy, customerIdentityCommitment: undefined },
    { ...policy, customerCertificateSha256: "f".repeat(64) },
  ])
    assert.ok(!accepts(invalid));
});

test("commitments are bound to the envelope and recipient and domains are separated", () => {
  const id = verified.spanishId;
  const value = commitMixedIdentity(key, scope, id);
  assert.ok(matchesMixedIdentity(key, scope, id, value));
  assert.ok(!matchesMixedIdentity(key, scope, "00000001R", value));
  for (const changed of [
    { ...scope, envelopeId: "different" },
    { ...scope, signerId: "different" },
  ])
    assert.ok(!matchesMixedIdentity(key, changed, id, value));
  assert.ok(!matchesMixedIdentity(Buffer.alloc(32, 2), scope, id, value));
  assert.notEqual(mixedIdentityRequestDigest(key, scope.envelopeId, id), value);
  assert.notEqual(
    mixedIdentityRequestDigest(key, scope.envelopeId, id),
    mixedIdentityRequestDigest(key, scope.signerId, id),
  );
  assert.deepEqual(
    mixedIdentityKey({ MIXED_IDENTITY_HMAC_KEY: key.toString("hex") }),
    key,
  );
  assert.equal(
    mixedIdentityKey({ MIXED_IDENTITY_HMAC_KEY: "1".repeat(64) + "\n" }),
    null,
  );
});
