import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, sign, X509Certificate } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { commitMixedIdentity } from "../mixed-identity.ts";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { contextTag, der, encode } from "./der.ts";
import {
  assertMixedCustomerCertificate,
  MixedCertificatePolicyError,
  verifyMixedRecipientCertificate,
} from "./mixed-certificate-policy.ts";
import { parseCertificate } from "./pdf-ltv.ts";
import {
  assembleSignedData,
  buildSignedAttributes,
  checkSignerSignature,
  signatureAlgorithmFor,
} from "./signer-cms.ts";

let dir: string;
let executable: string;
const path = (name: string) => join(dir, name);
const write = (name: string, data: string) => writeFileSync(path(name), data);
const read = (name: string) => readFileSync(path(name), "utf8");

function run(...args: string[]) {
  execFileSync("openssl", args, { cwd: dir, stdio: "pipe" });
}

const rootExt = [
  "basicConstraints=critical,CA:TRUE,pathlen:1",
  "keyUsage=critical,keyCertSign,cRLSign",
  "subjectKeyIdentifier=hash",
];
const issuedExt = [
  "subjectKeyIdentifier=hash",
  "authorityKeyIdentifier=keyid:always",
];
const caCrlUrl = "http://127.0.0.1:1/ca.crl";
const leafCrlUrl = "http://www.cert.fnmt.es/crlsacusu/CRLU8123.crl";
const leafExt = [
  "basicConstraints=critical,CA:FALSE",
  // No request may be made to URLs supplied by the certificate, even for a
  // missing intermediate or missing revocation evidence.
  "authorityInfoAccess=caIssuers;URI:http://127.0.0.1:1/issuer,OCSP;URI:http://127.0.0.1:1/ocsp",
  `crlDistributionPoints=URI:${leafCrlUrl}`,
  ...issuedExt,
];

function selfSigned(name: string, ca: boolean) {
  run(
    "req",
    "-new",
    "-x509",
    "-newkey",
    "ec",
    "-pkeyopt",
    "ec_paramgen_curve:P-256",
    "-nodes",
    "-sha256",
    "-days",
    "30",
    "-subj",
    `/CN=${ca ? name : "Signing customer"}`,
    "-keyout",
    `${name}.key`,
    "-out",
    `${name}.pem`,
    ...(ca
      ? rootExt
      : [
          "basicConstraints=critical,CA:FALSE",
          "keyUsage=critical,digitalSignature",
        ]
    ).flatMap((ext) => ["-addext", ext]),
  );
}

function issue(
  name: string,
  issuer: string,
  serial: number,
  extensions: string[],
  dates: string[] = [],
  subject?: string,
) {
  run(
    "req",
    "-new",
    "-newkey",
    ...(subject ? ["rsa:2048"] : ["ec", "-pkeyopt", "ec_paramgen_curve:P-256"]),
    "-nodes",
    "-subj",
    subject ??
      `/CN=${name.startsWith("intermediate") ? "Intermediate CA" : "Signing customer"}`,
    "-keyout",
    `${name}.key`,
    "-out",
    `${name}.csr`,
  );
  write("extensions.cnf", `[profile]\n${extensions.join("\n")}\n`);
  if (dates.length) {
    run(
      "ca",
      "-config",
      `${issuer}.cnf`,
      "-batch",
      "-notext",
      "-extfile",
      "extensions.cnf",
      "-extensions",
      "profile",
      "-in",
      `${name}.csr`,
      "-out",
      `${name}.pem`,
      ...dates,
    );
  } else {
    run(
      "x509",
      "-req",
      "-CA",
      `${issuer}.pem`,
      "-CAkey",
      `${issuer}.key`,
      "-sha256",
      "-set_serial",
      String(serial),
      "-days",
      "14",
      "-extfile",
      "extensions.cnf",
      "-extensions",
      "profile",
      "-in",
      `${name}.csr`,
      "-out",
      `${name}.pem`,
    );
  }
}

function idp(uri: string, kind: 1 | 2, extra: Buffer[] = []): string {
  const distributionPoint = encode(
    contextTag(0),
    encode(contextTag(0), encode(contextTag(6, false), Buffer.from(uri))),
  );
  return `2.5.29.28 = critical,DER:${der
    .sequence(
      distributionPoint,
      encode(contextTag(kind, false), Buffer.of(0xff)),
      ...extra,
    )
    .toString("hex")}`;
}

function setupCa(name: string) {
  write(`${name}.index`, "");
  write(`${name}.index.attr`, "unique_subject = no\n");
  write(`${name}.serial`, "1000\n");
  write(
    `${name}.cnf`,
    `[ca]\ndefault_ca = issuer\n[issuer]
certificate = ${name}.pem
private_key = ${name}.key
database = ${name}.index
serial = ${name}.serial
new_certs_dir = .
default_md = sha256
default_crl_days = 1
policy = names
[names]
commonName = supplied
[delta]
2.5.29.27 = critical,DER:02:01:01
[scoped_ca]
${idp(caCrlUrl, 2)}
[scoped_leaf]
${idp(leafCrlUrl, 1)}
[wrong_kind]
${idp(leafCrlUrl, 2)}
[wrong_uri]
${idp("http://127.0.0.1:1/other-partition", 1)}
[only_reasons]
${idp(leafCrlUrl, 1, [encode(contextTag(3, false), Buffer.of(6, 0x40))])}
[indirect]
${idp(leafCrlUrl, 1, [encode(contextTag(4, false), Buffer.of(0xff))])}
`,
  );
}

function crl(issuer: string, output: string, ...args: string[]) {
  run(
    "ca",
    "-config",
    `${issuer}.cnf`,
    "-gencrl",
    "-out",
    `${output}.crl`,
    ...args,
  );
}

function bundle(output: string, ...files: string[]) {
  write(output, files.map(read).join(""));
}

const time = (offset: number) =>
  new Date(Date.now() + offset)
    .toISOString()
    .slice(0, 19)
    .replace(/[-:T]/g, "") + "Z";
const day = 86_400_000;

before(() => {
  executable = execFileSync("which", ["openssl"], { encoding: "utf8" }).trim();
  dir = mkdtempSync(join(tmpdir(), "signudoc-mixed-policy-test-"));
  selfSigned("root", true);
  selfSigned("unrelated", true);
  selfSigned("self", false);
  const intermediateExt = [
    "basicConstraints=critical,CA:TRUE,pathlen:0",
    rootExt[1]!,
    `crlDistributionPoints=URI:${caCrlUrl}`,
    ...issuedExt,
  ];
  issue("intermediate", "root", 1, intermediateExt);
  issue("intermediate-other-key", "root", 2, intermediateExt);
  issue("direct", "root", 3, [
    ...leafExt,
    "keyUsage=critical,digitalSignature",
  ]);
  setupCa("root");
  setupCa("intermediate");
  for (const [serial, name, ...ext] of [
    [
      2,
      "good",
      "keyUsage=critical,digitalSignature",
      "extendedKeyUsage=1.3.6.1.5.5.7.3.36",
    ],
    [3, "revoked", "keyUsage=critical,nonRepudiation"],
    [4, "encipherment", "keyUsage=critical,keyEncipherment"],
    [
      5,
      "server",
      "keyUsage=critical,digitalSignature",
      "extendedKeyUsage=serverAuth",
    ],
    [6, "no-usage"],
    [
      7,
      "fnmt-eku",
      "keyUsage=critical,nonRepudiation",
      "extendedKeyUsage=clientAuth,1.3.6.1.4.1.311.10.3.12",
    ],
  ] as const)
    issue(name, "intermediate", serial, [...leafExt, ...ext]);
  issue(
    "expired",
    "intermediate",
    0,
    [...leafExt, "keyUsage=critical,digitalSignature"],
    ["-startdate", time(-3 * day), "-enddate", time(-2 * day)],
  );
  issue(
    "future",
    "intermediate",
    0,
    [...leafExt, "keyUsage=critical,digitalSignature"],
    ["-startdate", time(day), "-enddate", time(2 * day)],
  );

  const citizenExt = [
    ...leafExt,
    "keyUsage=critical,digitalSignature",
    "certificatePolicies=1.3.6.1.4.1.5734.3.10.1,0.4.0.194112.1.0",
  ];
  const citizenSubjects = [
    [
      "id-dni",
      "/C=ES/serialNumber=IDCES-00000000T/CN=Unrelated Display Name",
      citizenExt,
    ],
    [
      "id-nie",
      "/C=ES/serialNumber=IDCES-X0000000T/CN=Another Display Name",
      citizenExt,
    ],
    [
      "id-other",
      "/C=ES/serialNumber=IDCES-00000001R/CN=Unrelated Display Name",
      citizenExt,
    ],
    ["id-cn-only", "/C=ES/CN=IDCES-00000000T", citizenExt],
    [
      "id-duplicate",
      "/C=ES/serialNumber=IDCES-00000000T/serialNumber=IDCES-00000000T/CN=Signing customer",
      citizenExt,
    ],
    [
      "id-bad-check",
      "/C=ES/serialNumber=IDCES-00000000R/CN=Signing customer",
      citizenExt,
    ],
    [
      "id-other-policy",
      "/C=ES/serialNumber=IDCES-00000000T/CN=Signing customer",
      [
        ...leafExt,
        "keyUsage=critical,digitalSignature",
        "certificatePolicies=0.4.0.194112.1.0",
      ],
    ],
  ] as const;
  for (const [index, [name, subject, profile]] of citizenSubjects.entries()) {
    issue(name, "intermediate", 100 + index, [...profile], [], subject);
  }
  run("ca", "-config", "intermediate.cnf", "-revoke", "id-other.pem");
  crl("root", "root");
  crl("root", "scoped-ca", "-crlexts", "scoped_ca");
  crl("intermediate", "old");
  crl(
    "intermediate",
    "stale",
    "-crl_lastupdate",
    time(-2 * day),
    "-crl_nextupdate",
    time(-day),
  );
  crl(
    "intermediate",
    "future",
    "-crl_lastupdate",
    time(day),
    "-crl_nextupdate",
    time(2 * day),
  );
  crl("intermediate", "delta", "-crlexts", "delta");
  run("ca", "-config", "intermediate.cnf", "-revoke", "revoked.pem");
  crl("intermediate", "current");
  for (const name of [
    "scoped_leaf",
    "wrong_kind",
    "wrong_uri",
    "only_reasons",
    "indirect",
  ]) {
    crl("intermediate", name, "-crlexts", name);
    bundle(`${name}.bundle`, `${name}.crl`, "scoped-ca.crl");
  }
  bundle(
    "identity-good.bundle",
    "scoped_leaf.crl",
    "wrong_uri.crl",
    "scoped-ca.crl",
  );
  bundle(
    "identity-duplicate.bundle",
    "scoped_leaf.crl",
    "scoped_leaf.crl",
    "scoped-ca.crl",
  );
  bundle("current.bundle", "current.crl", "root.crl");
  bundle("duplicate.bundle", "old.crl", "current.crl", "root.crl");
  for (const name of ["stale", "future", "delta", "old"])
    bundle(`${name}.bundle`, `${name}.crl`, "root.crl");

  const der = Buffer.from(read("current.crl").split("-----")[2]!, "base64");
  der[der.length - 1] ^= 1;
  write(
    "forged.crl",
    `-----BEGIN X509 CRL-----\n${der
      .toString("base64")
      .match(/.{1,64}/g)!
      .join("\n")}\n-----END X509 CRL-----\n`,
  );
  bundle("forged.bundle", "forged.crl", "root.crl");

  run("ca", "-config", "root.cnf", "-revoke", "intermediate.pem");
  crl("root", "root-revoked");
  bundle("intermediate-revoked.bundle", "current.crl", "root-revoked.crl");
  crl("root", "scoped-ca-revoked", "-crlexts", "scoped_ca");
  bundle(
    "scoped-intermediate-revoked.bundle",
    "scoped_leaf.crl",
    "scoped-ca-revoked.crl",
  );
});

after(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

function env(crls = "current.bundle") {
  return {
    MIXED_CERTIFICATE_OPENSSL_PATH: executable,
    MIXED_CERTIFICATE_TRUST_ROOTS_PATH: path("root.pem"),
    MIXED_CERTIFICATE_INTERMEDIATES_PATH: path("intermediate.pem"),
    MIXED_CERTIFICATE_CRLS_PATH: path(crls),
  };
}

function input(name: string) {
  const der = new X509Certificate(read(`${name}.pem`)).raw;
  return {
    certificate: parseCertificate(der),
    expected: {
      certificateSha256: createHash("sha256").update(der).digest("hex"),
    },
  };
}

function verify(name: string, config = env()) {
  const { certificate, expected } = input(name);
  return assertMixedCustomerCertificate(certificate, expected, config);
}

function rejected(result: Promise<void>) {
  return assert.rejects(result, (error) => {
    assert.ok(error instanceof MixedCertificatePolicyError);
    assert.equal(
      error.message,
      "The customer's certificate could not be validated for mixed signing.",
    );
    assert.deepEqual(Object.keys(error), ["name"]);
    return true;
  });
}

test("accepts the leaf from a checked CMS only with a pinned and current trusted path", async () => {
  const { certificate, expected } = input("good");
  const digest = createHash("sha256").update("local PDF revision").digest();
  const attrs = buildSignedAttributes({
    certificate: certificate.der,
    contentDigest: digest,
  });
  const cms = assembleSignedData({
    certificates: [certificate.der],
    signedAttributes: attrs,
    signature: sign("sha256", attrs, read("good.key")),
    signatureAlgorithm: signatureAlgorithmFor(certificate),
  });
  const checked = checkSignerSignature(cms, digest, { level: "advanced" });
  await assertMixedCustomerCertificate(checked.certificate, expected, env());
});

test("verified recipient uses signed DNI/NIE, pinned trust and current signed CRLs", async (t) => {
  const key = Buffer.alloc(32, 77);
  const scope = {
    envelopeId: "synthetic-envelope",
    signerId: "synthetic-recipient",
  };
  const config = {
    ...env(),
    MIXED_IDENTITY_HMAC_KEY: key.toString("hex"),
    MIXED_IDENTITY_PROVIDER_CERT_PATH: path("id-dni.pem"),
  };
  const bind = (id: string) => ({
    scope,
    commitment: commitMixedIdentity(key, scope, id),
    excludedFingerprint: input("direct").certificate.fingerprint,
  });
  const leaf = (name: string) => input(name).certificate;
  const productionFile = new URL(
    "./mixed-certificate-policy.ts",
    import.meta.url,
  );
  const syntheticFile = new URL("?synthetic-fnmt-issuer", productionFile);
  // The production pin is constant, never configured by a request or env.
  // Load an isolated test copy with only that comparison pointed at our PKI.
  const hook = registerHooks({
    load(url, context, nextLoad) {
      const loaded = nextLoad(url, context);
      if (url !== syntheticFile.href) return loaded;
      const source = readFileSync(productionFile, "utf8");
      const rootCheck = "root.fingerprint === FNMT_ROOT_SHA256";
      const issuerCheck = "intermediate?.fingerprint === FNMT_USUARIOS_SHA256";
      assert.ok(source.includes(rootCheck) && source.includes(issuerCheck));
      return {
        ...loaded,
        source: source
          .replace(
            rootCheck,
            `root.fingerprint === "${leaf("root").fingerprint}"`,
          )
          .replace(
            issuerCheck,
            `intermediate?.fingerprint === "${leaf("intermediate").fingerprint}"`,
          ),
      };
    },
  });
  let synthetic;
  try {
    synthetic = (await import(
      syntheticFile.href
    )) as typeof import("./mixed-certificate-policy.ts");
  } finally {
    hook.deregister();
  }
  await assert.rejects(
    verifyMixedRecipientCertificate(leaf("id-dni"), bind("00000000T"), config),
  );
  let arl = "scoped-ca.crl";
  let partition = "scoped_leaf.crl";
  const mockFetch = t.mock.method(
    globalThis,
    "fetch",
    async (url: RequestInfo | URL, init?: RequestInit) => {
      assert.equal(init?.redirect, "error");
      assert.equal(init?.cache, "no-store");
      const file =
        url === "https://www.cert.fnmt.es/crls/ARLFNMTRCM.crl"
          ? arl
          : url === "https://www.cert.fnmt.es/crlsacusu/CRLU8123.crl"
            ? partition
            : undefined;
      assert.ok(file, "only two fixed FNMT HTTPS requests are allowed");
      return new Response(
        new Uint8Array(Buffer.from(read(file).split("-----")[2]!, "base64")),
      );
    },
  );
  await synthetic.assertMixedRecipientPreselection(
    leaf("id-dni"),
    bind("00000000T"),
    config,
  );
  assert.equal(mockFetch.mock.callCount(), 2);
  for (const [name, id] of [
    ["id-dni", "00000000T"],
    ["id-nie", "X0000000T"],
  ] as const) {
    const certificate = leaf(name);
    const digest = createHash("sha256")
      .update("synthetic PDF revision")
      .digest();
    const attrs = buildSignedAttributes({
      certificate: certificate.der,
      contentDigest: digest,
    });
    const cms = assembleSignedData({
      certificates: [certificate.der],
      signedAttributes: attrs,
      signature: sign("sha256", attrs, read(`${name}.key`)),
      signatureAlgorithm: signatureAlgorithmFor(certificate),
    });
    const checked = checkSignerSignature(cms, digest, { level: "advanced" });
    const proof = await synthetic.verifyMixedRecipientCertificate(
      checked.certificate,
      bind(id),
      config,
    );
    assert.ok(
      synthetic.matchesVerifiedMixedRecipient(
        proof,
        scope,
        bind(id).commitment,
        certificate.fingerprint,
      ),
    );
    assert.ok(
      !synthetic.matchesVerifiedMixedRecipient(
        proof,
        { ...scope, signerId: "other" },
        bind(id).commitment,
        certificate.fingerprint,
      ),
    );
    assert.ok(
      !synthetic.matchesVerifiedMixedRecipient(
        proof,
        scope,
        bind(id).commitment,
        leaf("direct").fingerprint,
      ),
    );
    assert.deepEqual(JSON.stringify(proof), "{}");
  }
  assert.equal(
    await synthetic.readMixedProviderSpanishId(
      leaf("id-dni").fingerprint,
      config,
    ),
    "00000000T",
  );
  await assert.rejects(
    synthetic.readMixedProviderSpanishId(leaf("id-nie").fingerprint, config),
  );
  const beforeWrongSubject = mockFetch.mock.callCount();
  for (const name of [
    "id-nie",
    "id-cn-only",
    "id-duplicate",
    "id-bad-check",
    "id-other-policy",
  ]) {
    await assert.rejects(
      synthetic.verifyMixedRecipientCertificate(
        leaf(name),
        bind("00000000T"),
        config,
      ),
    );
  }
  assert.equal(mockFetch.mock.callCount(), beforeWrongSubject);
  await assert.rejects(
    synthetic.verifyMixedRecipientCertificate(
      leaf("id-other"),
      bind("00000001R"),
      config,
    ),
  );
  await assert.rejects(
    synthetic.verifyMixedRecipientCertificate(
      leaf("id-dni"),
      { ...bind("00000000T"), excludedFingerprint: leaf("id-dni").fingerprint },
      config,
    ),
  );
  await assert.rejects(
    synthetic.verifyMixedRecipientCertificate(
      leaf("id-dni"),
      { ...bind("00000000T"), scope: { ...scope, envelopeId: "other" } },
      config,
    ),
  );
  for (const file of [
    "wrong_uri.crl",
    "wrong_kind.crl",
    "current.crl",
    "only_reasons.crl",
    "indirect.crl",
    "stale.crl",
    "future.crl",
    "delta.crl",
    "forged.crl",
  ]) {
    partition = file;
    await assert.rejects(
      synthetic.verifyMixedRecipientCertificate(
        leaf("id-dni"),
        bind("00000000T"),
        config,
      ),
    );
  }
  partition = "scoped_leaf.crl";
  arl = "scoped-intermediate-revoked.crl";
  const beforeRevokedIssuer = mockFetch.mock.callCount();
  await assert.rejects(
    synthetic.verifyMixedRecipientCertificate(
      leaf("id-dni"),
      bind("00000000T"),
      config,
    ),
  );
  assert.equal(mockFetch.mock.callCount(), beforeRevokedIssuer + 1);
});

test("the same holder name cannot substitute for the pinned DER", async () => {
  const { certificate } = input("good");
  await rejected(
    assertMixedCustomerCertificate(
      certificate,
      input("revoked").expected,
      env("old.bundle"),
    ),
  );
  await rejected(
    assertMixedCustomerCertificate(
      certificate,
      { certificateSha256: certificate.fingerprint + "\n" },
      env(),
    ),
  );
});

test("a correct pin cannot make self-signed, CA, invalid-date or wrong-use certificates eligible", async () => {
  for (const name of [
    "self",
    "intermediate",
    "expired",
    "future",
    "encipherment",
    "server",
    "no-usage",
  ]) {
    await rejected(verify(name));
  }
});

test("revocation of the leaf or an intermediate blocks a correctly pinned certificate", async () => {
  await verify("revoked", env("old.bundle"));
  await rejected(verify("revoked"));
  await rejected(verify("revoked", env("duplicate.bundle")));
  await rejected(verify("good", env("intermediate-revoked.bundle")));
});

test("checks the IDP URI and certificate type for each non-anchor, including revoked intermediates", async () => {
  await verify("good", env("scoped_leaf.bundle"));
  await verify("fnmt-eku", env("scoped_leaf.bundle"));
  await rejected(verify("revoked", env("scoped_leaf.bundle")));
  await rejected(verify("good", env("scoped-intermediate-revoked.bundle")));
  for (const name of ["wrong_kind", "wrong_uri", "only_reasons", "indirect"]) {
    await rejected(verify("good", env(`${name}.bundle`)));
  }
});

test("a direct root path works only without an intermediate, and an issuer name cannot substitute for the configured key", async () => {
  await verify("direct", {
    ...env("root.crl"),
    MIXED_CERTIFICATE_INTERMEDIATES_PATH: "",
  });
  await rejected(verify("direct"));
  await rejected(
    verify("good", {
      ...env(),
      MIXED_CERTIFICATE_INTERMEDIATES_PATH: path("intermediate-other-key.pem"),
    }),
  );
});

test("missing, stale, future, delta or incorrectly signed CRLs cannot provide good status", async () => {
  for (const name of [
    "root.crl",
    "current.crl",
    "stale.bundle",
    "future.bundle",
    "delta.bundle",
    "forged.bundle",
  ]) {
    await rejected(verify("good", env(name)));
  }
});

test("fails closed without a configured validator, the right root or a configured intermediate", async () => {
  const { certificate, expected } = input("good");
  await rejected(assertMixedCustomerCertificate(certificate, expected, {}));
  await rejected(
    verify("good", {
      ...env(),
      MIXED_CERTIFICATE_OPENSSL_PATH: path("absent"),
    }),
  );
  await rejected(
    verify("good", {
      ...env(),
      MIXED_CERTIFICATE_TRUST_ROOTS_PATH: path("unrelated.pem"),
    }),
  );
  await rejected(
    verify("good", { ...env(), MIXED_CERTIFICATE_INTERMEDIATES_PATH: "" }),
  );
});
