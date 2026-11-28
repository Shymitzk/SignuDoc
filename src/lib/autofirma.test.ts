import assert from "node:assert/strict";
import test from "node:test";

import {
  AUTOFIRMA_PATH,
  autoFirmaCertificateFingerprint,
  autoFirmaPageUrl,
  isAutoFirmaDesktop,
  parseAutoFirmaChallenge,
  parseAutoFirmaCompletion,
  parseAutoFirmaSelectedCertificate,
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

test("the pilot only offers Windows desktop Chrome or Edge", () => {
  const chrome = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/150.0.0.0";
  assert.equal(isAutoFirmaDesktop(chrome), true);
  assert.equal(isAutoFirmaDesktop(`${chrome} Edg/150.0.0.0`), true);
  assert.equal(isAutoFirmaDesktop(chrome, true), false);
  for (const userAgent of [
    "",
    `${chrome} Mobile`,
    chrome.replace("Windows NT 10.0", "Linux"),
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Firefox/150.0",
  ]) {
    assert.equal(isAutoFirmaDesktop(userAgent), false);
  }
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

test("provider handoff accepts an exact SHA-256 pin in the fragment only", () => {
  const pin = "ab".repeat(32);
  const challenge = new URLSearchParams({ state, digest, pin });
  assert.deepEqual(parseAutoFirmaChallenge(`#${challenge}`), {
    state,
    digest,
    pin,
  });
  for (const bad of ["", `${pin}\n`, "AB".repeat(32), `${pin}:`]) {
    challenge.set("pin", bad);
    assert.equal(parseAutoFirmaChallenge(`#${challenge}`), null);
  }
});

test("certificate selection body is bounded and canonical", () => {
  const bytes = Buffer.from([255, 255]);
  for (const encoding of ["base64", "base64url"] as const) {
    assert.deepEqual(
      parseAutoFirmaSelectedCertificate(bytes.toString(encoding)),
      bytes,
    );
  }
  for (const bad of [
    undefined,
    "Zh==",
    "Zg=",
    "Zg==\n",
    Buffer.alloc(16_385).toString("base64"),
  ]) {
    assert.equal(parseAutoFirmaSelectedCertificate(bad), null);
  }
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
