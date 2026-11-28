import assert from "node:assert/strict";
import test from "node:test";

import {
  AUTOFIRMA_PATH,
  autoFirmaCertificateFingerprint,
  autoFirmaPageUrl,
  parseAutoFirmaChallenge,
  parseAutoFirmaCompletion,
} from "./autofirma.ts";

const state = Buffer.alloc(24, 4).toString("base64url");
const digest = Buffer.alloc(32, 255).toString("base64");
const fingerprint = Array(32).fill("AB").join(":");

test("the pilot requires an explicit selection and one SHA-256 certificate fingerprint", () => {
  assert.equal(
    autoFirmaCertificateFingerprint({
      AUTOFIRMA_TEST_CERT_SHA256: fingerprint,
      SIGNING_PROVIDER: "autofirma",
    }),
    "ab".repeat(32),
  );
  assert.equal(
    autoFirmaCertificateFingerprint({
      AUTOFIRMA_TEST_CERT_SHA256: fingerprint,
    }),
    null,
  );
  assert.equal(
    autoFirmaCertificateFingerprint({
      AUTOFIRMA_TEST_CERT_SHA256: "test",
      SIGNING_PROVIDER: "autofirma",
    }),
    null,
  );
});

test("the launch URL carries the state and the PDF digest in a same-origin fragment", () => {
  const url = new URL(
    autoFirmaPageUrl(
      "https://firma.example/api/signing/provider/return",
      state,
      digest,
    ),
  );

  assert.equal(url.origin, "https://firma.example");
  assert.equal(url.pathname, AUTOFIRMA_PATH);
  assert.equal(url.search, "");
  assert.deepEqual(parseAutoFirmaChallenge(url.hash), { state, digest });
  assert.equal(parseAutoFirmaChallenge("#state=abc&digest=abc"), null);
});

test("the completion gate accepts usable base64 and rejects malformed or oversized inputs", () => {
  const signature = Buffer.from([255, 254, 253]);
  assert.deepEqual(
    parseAutoFirmaCompletion({ state, cms: signature.toString("base64url") }),
    { state, cms: signature },
  );
  assert.equal(
    parseAutoFirmaCompletion({ state: "<invalid>", cms: "AQ==" }),
    null,
  );
  assert.equal(parseAutoFirmaCompletion({ state, cms: "Z" }), null);
  assert.equal(parseAutoFirmaCompletion({ state, cms: "Zh==" }), null);
  assert.equal(
    parseAutoFirmaCompletion({
      state,
      cms: Buffer.alloc(32_769).toString("base64"),
    }),
    null,
  );
});
