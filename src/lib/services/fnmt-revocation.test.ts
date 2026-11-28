import assert from "node:assert/strict";
import { test } from "node:test";
import {
  fetchFnmtCrl,
  fnmtCitizenPartition,
  FnmtRevocationUnavailableError,
  withFnmtValidation,
} from "./fnmt-revocation.ts";

test("accepts only the signed FNMT RSA CDP format and rebuilds HTTPS", async (t) => {
  const base = "http://www.cert.fnmt.es/crlsacusu/CRLU";
  const cdp = `${base}4239.crl`;
  assert.equal(fnmtCitizenPartition(cdp), "4239");
  for (const other of [
    `${base}04239.crl`,
    `${base}42.39.crl`,
    `${base}4239.crl#`,
    `${cdp}\n`,
    `${base}4239.crl?`,
    `${base}4239.crl/`,
    ` ${cdp}`,
    cdp.replace("http:", "https:"),
    cdp.replace(".es/", ".es:80/"),
  ])
    assert.equal(fnmtCitizenPartition(other), undefined);
  const mock = t.mock.method(
    globalThis,
    "fetch",
    async (url: RequestInfo | URL, options?: RequestInit) => {
      assert.ok(
        new Set([
          "https://www.cert.fnmt.es/crlsacusu/CRLU4239.crl",
          "https://www.cert.fnmt.es/crls/ARLFNMTRCM.crl",
        ]).has(String(url)),
      );
      assert.equal(options?.redirect, "error");
      assert.equal(options?.cache, "no-store");
      assert.ok(options?.signal instanceof AbortSignal);
      return new Response(new Uint8Array([1, 2]));
    },
  );
  await assert.rejects(fetchFnmtCrl("4239/"), FnmtRevocationUnavailableError);
  assert.equal(mock.mock.callCount(), 0);
  assert.deepEqual(await fetchFnmtCrl("4239"), Buffer.of(1, 2));
  assert.deepEqual(await fetchFnmtCrl(), Buffer.of(1, 2));
  assert.equal(mock.mock.callCount(), 2);
});

test("transport rejects redirects, HTTP errors, oversized and empty body with no retry", async (t) => {
  const replies = [
    Response.redirect("https://www.cert.fnmt.es/", 302),
    new Response(null, { status: 503 }),
    new Response(new Uint8Array(1_048_577)),
    new Response(null),
  ];
  const mock = t.mock.method(globalThis, "fetch", async () => replies.shift()!);
  for (let i = 1; i <= 4; ++i) {
    await assert.rejects(fetchFnmtCrl("4239"), FnmtRevocationUnavailableError);
    assert.equal(mock.mock.callCount(), i);
  }
});

test("per-process validation concurrency is bounded and slots are released", async () => {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const tasks = Array.from({ length: 4 }, () =>
    withFnmtValidation(() => pending),
  );
  try {
    await assert.rejects(
      withFnmtValidation(async () => assert.fail()),
      FnmtRevocationUnavailableError,
    );
  } finally {
    release();
    await Promise.all(tasks);
  }
  await assert.rejects(
    withFnmtValidation(async () => {
      throw new Error("synthetic");
    }),
    /synthetic/,
  );
  assert.equal(await withFnmtValidation(async () => "available"), "available");
});
