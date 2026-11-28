// A synthetic FNMT-shaped RSA PKI. Its keys and identities are exclusively test
// fixtures; production pins are never configured through environment values.
import { execFile } from "node:child_process";
import { X509Certificate } from "node:crypto";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

import { contextTag, der, encode } from "./der.ts";

export async function makeSyntheticFnmtPki(workspace: string) {
  const cwd = await mkdtemp(join(workspace, "synthetic-fnmt-"));
  const exec = promisify(execFile);
  const opensslPath = (await exec("which", ["openssl"])).stdout.trim();
  const run = (...args: string[]) => exec(opensslPath, args, { cwd });
  const write = (name: string, value: string) =>
    writeFile(join(cwd, name), value, { mode: 0o600 });
  const read = (name: string) => readFile(join(cwd, name), "utf8");
  const cert = async (name: string) =>
    new X509Certificate(await read(`${name}.pem`)).raw;
  const cdp = (partition: number) =>
    `http://www.cert.fnmt.es/crlsacusu/CRLU${partition}.crl`;
  const basic = [
    "subjectKeyIdentifier=hash",
    "authorityKeyIdentifier=keyid:always",
  ];
  const ca = ["keyUsage=critical,keyCertSign,cRLSign", ...basic];
  await run(
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-sha256",
    "-days",
    "1",
    "-subj",
    "/CN=Synthetic root",
    "-keyout",
    "root.key",
    "-out",
    "root.pem",
    "-addext",
    "basicConstraints=critical,CA:TRUE,pathlen:1",
    ...ca.flatMap((ext) => ["-addext", ext]),
  );

  async function issue(
    name: string,
    subject: string,
    number: number,
    issuer: string,
    extensions: string[],
  ) {
    await run(
      "req",
      "-new",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-subj",
      subject,
      "-keyout",
      `${name}.key`,
      "-out",
      `${name}.csr`,
    );
    await write(`${name}.ext`, `${extensions.join("\n")}\n`);
    await run(
      "x509",
      "-req",
      "-sha256",
      "-days",
      "1",
      "-CA",
      `${issuer}.pem`,
      "-CAkey",
      `${issuer}.key`,
      "-set_serial",
      String(number),
      "-extfile",
      `${name}.ext`,
      "-in",
      `${name}.csr`,
      "-out",
      `${name}.pem`,
    );
  }
  await issue("issuer", "/CN=Synthetic issuer", 101, "root", [
    "basicConstraints=critical,CA:TRUE,pathlen:0",
    ...ca,
  ]);
  async function issueLeaf(
    name: string,
    cn: string,
    id: string,
    serial: number,
    partition: number,
  ) {
    await issue(
      name,
      `/C=ES/serialNumber=IDCES-${id}/CN=${cn}`,
      serial,
      "issuer",
      [
        "basicConstraints=critical,CA:FALSE",
        "keyUsage=critical,digitalSignature",
        ...basic,
        "certificatePolicies=1.3.6.1.4.1.5734.3.10.1,0.4.0.194112.1.0",
        `crlDistributionPoints=URI:${cdp(partition)}`,
      ],
    );
    return {
      chain: [await cert(name), await cert("issuer")],
      privateKeyPem: await read(`${name}.key`),
    };
  }
  const first = await issueLeaf(
    "first",
    "Riley Recipient",
    "00000001R",
    102,
    7101,
  );
  const customer = await issueLeaf(
    "customer",
    "Synthetic recipient",
    "00000000T",
    103,
    7102,
  );
  const renewal = await issueLeaf(
    "renewal",
    "Synthetic recipient",
    "00000000T",
    104,
    7102,
  );

  const idp = (partition: number) =>
    der
      .sequence(
        encode(
          contextTag(0),
          encode(
            contextTag(0),
            encode(contextTag(6, false), Buffer.from(cdp(partition))),
          ),
        ),
        encode(contextTag(1, false), Buffer.of(255)),
      )
      .toString("hex");
  async function crl(name: string, signer: string, partition?: number) {
    await write(`${name}.db`, "");
    await write(
      `${name}.cnf`,
      `[ca]\ndefault_ca=issuer\n[issuer]\ncertificate=${signer}.pem\nprivate_key=${signer}.key\ndatabase=${name}.db\ndefault_md=sha256\ndefault_crl_days=1\ncrl_extensions=extensions\n[extensions]\nauthorityKeyIdentifier=keyid:always\n${partition ? `2.5.29.28=critical,DER:${idp(partition)}\n` : ""}`,
    );
    const { stdout } = await run("ca", "-config", `${name}.cnf`, "-gencrl");
    return Buffer.from(stdout.split("-----")[2]!, "base64");
  }
  const responses = new Map<string, Buffer>([
    ["https://www.cert.fnmt.es/crls/ARLFNMTRCM.crl", await crl("arl", "root")],
    ...(await Promise.all(
      [7101, 7102].map(
        async (p) =>
          [
            cdp(p).replace("http:", "https:"),
            await crl(`crlu${p}`, "issuer", p),
          ] as const,
      ),
    )),
  ]);
  return {
    first,
    customer,
    renewal,
    responses,
    root: await cert("root"),
    issuer: await cert("issuer"),
    config: {
      MIXED_CERTIFICATE_OPENSSL_PATH: opensslPath,
      MIXED_CERTIFICATE_TRUST_ROOTS_PATH: join(cwd, "root.pem"),
      MIXED_CERTIFICATE_INTERMEDIATES_PATH: join(cwd, "issuer.pem"),
      MIXED_IDENTITY_PROVIDER_CERT_PATH: join(cwd, "first.pem"),
      MIXED_IDENTITY_HMAC_KEY: "4d".repeat(32),
    },
  };
}
