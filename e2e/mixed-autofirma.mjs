// Standalone browser regression against a production build and a disposable loopback DB.
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { createHash, randomUUID, sign, X509Certificate } from "node:crypto";
import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { chromium, devices, expect } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import pg from "pg";
import { runMigrations } from "../db/migrate.mjs";
import {
  replaceDraftEnvelopeFields,
  replaceDraftEnvelopeSigners,
} from "../src/lib/envelopes.ts";
import { createStorageService } from "../src/lib/services/storage.ts";
import { commitMixedIdentity } from "../src/lib/mixed-identity.ts";
import { issueSigningLink } from "../src/lib/services/signing-links.ts";
import { parseCertificate } from "../src/lib/services/pdf-ltv.ts";
import {
  assembleSignedData,
  buildSignedAttributes,
  signatureAlgorithmFor,
} from "../src/lib/services/signer-cms.ts";

const target = new URL(process.env.E2E_DATABASE_URL ?? "");
if (
  target.protocol !== "postgres:" ||
  target.hostname !== "127.0.0.1" ||
  !target.port ||
  !/^\/signudoc_[a-z0-9_]*e2e[a-z0-9_]*$/.test(target.pathname)
) {
  throw new Error(
    "Use a fresh, disposable loopback PostgreSQL database named signudoc_*e2e*.",
  );
}
const admin = new URL(target);
admin.pathname = "/postgres";
const adminDb = new pg.Client({ connectionString: admin.href });
await adminDb.connect();
try {
  // CREATE (not reset): refuse to reuse any database, even a previous test DB.
  await adminDb.query(`CREATE DATABASE ${target.pathname.slice(1)}`);
} finally {
  await adminDb.end();
}
await runMigrations({ connectionString: target.href, log: () => {} });
const db = new pg.Pool({ connectionString: target.href });
const dir = await mkdtemp(join(tmpdir(), "signudoc-mixed-e2e-"));
const portProbe = createServer().listen(0, "127.0.0.1");
await once(portProbe, "listening");
const port = portProbe.address().port;
await new Promise((resolve) => portProbe.close(resolve));
const baseURL = `http://127.0.0.1:${port}`;
const ownerName = "Browser Provider Tester";
const owner = "browser-provider@example.test";
const outbox = join(dir, "outbox");
const env = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  TMPDIR: dir,
  DATABASE_URL: target.href,
  APP_URL: baseURL,
  BETTER_AUTH_URL: baseURL,
  BETTER_AUTH_SECRET: "signudoc-e2e-only-not-a-production-secret-0123456789",
  EMAIL_DRIVER: "capture",
  EMAIL_CAPTURE_DIR: outbox,
  STORAGE_DRIVER: "local",
  STORAGE_LOCAL_DIR: join(dir, "storage"),
  PASSWORD_BREACH_CHECK: "off",
  NEXT_TELEMETRY_DISABLED: "1",
  SETUP_TOKEN: "local-only-test",
};
const files = createStorageService({ env });
const winUA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/150.0.0.0 Safari/537.36";
const hash = (data) => createHash("sha256").update(data).digest("hex");
let server, browser;

async function start(extra = {}) {
  server = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "-H",
      "127.0.0.1",
      "-p",
      String(port),
    ],
    {
      env: { ...env, ...extra },
      stdio: "inherit",
    },
  );
  await expect
    .poll(
      async () => {
        if (server.exitCode !== null)
          throw new Error(`Next exited: ${server.exitCode}`);
        return (await fetch(`${baseURL}/icon.svg`).catch(() => null))?.status;
      },
      { timeout: 20_000 },
    )
    .toBe(200);
}

async function stop() {
  if (server && server.exitCode === null && server.signalCode === null) {
    const exited = once(server, "exit");
    server.kill("SIGTERM");
    await exited;
  }
}

async function syntheticCertificate() {
  const executable = (
    await promisify(execFile)("which", ["openssl"])
  ).stdout.trim();
  const run = (...args) => promisify(execFile)(executable, args, { cwd: dir });
  await run(
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-days",
    "1",
    "-subj",
    "/CN=Local Browser Test Root",
    "-keyout",
    "ca.key",
    "-out",
    "ca.pem",
    "-addext",
    "basicConstraints=critical,CA:TRUE,pathlen:0",
    "-addext",
    "keyUsage=critical,keyCertSign,cRLSign",
    "-addext",
    "subjectKeyIdentifier=hash",
  );
  await run(
    "req",
    "-new",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-subj",
    `/CN=${ownerName}`,
    "-keyout",
    "leaf.key",
    "-out",
    "leaf.csr",
  );
  await writeFile(
    join(dir, "leaf.ext"),
    "basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nsubjectKeyIdentifier=hash\nauthorityKeyIdentifier=keyid:always\n",
  );
  await run(
    "x509",
    "-req",
    "-CA",
    "ca.pem",
    "-CAkey",
    "ca.key",
    "-set_serial",
    "1234",
    "-days",
    "1",
    "-in",
    "leaf.csr",
    "-out",
    "leaf.pem",
    "-extfile",
    "leaf.ext",
  );
  await writeFile(join(dir, "index.txt"), "");
  await writeFile(
    join(dir, "ca.cnf"),
    "[ca]\ndefault_ca=issuer\n[issuer]\ncertificate=ca.pem\nprivate_key=ca.key\ndatabase=index.txt\ndefault_md=sha256\ndefault_crl_days=1\n",
  );
  await run("ca", "-config", "ca.cnf", "-gencrl", "-out", "ca.crl");
  const [leaf, root] = await Promise.all(
    ["leaf.pem", "ca.pem"].map(
      async (f) => new X509Certificate(await readFile(join(dir, f))).raw,
    ),
  );
  return {
    executable,
    leaf,
    root,
    privateKey: await readFile(join(dir, "leaf.key")),
  };
}

async function createDraft(userId, title, customer) {
  const id = randomUUID();
  const source = await PDFDocument.create();
  source
    .addPage([612, 792])
    .drawText("Synthetic signing regression", { x: 60, y: 700 });
  const body = await source.save();
  const key = `test/${id}/source.pdf`;
  await files.putObject({ key, body, contentType: "application/pdf" });
  await db.query(
    `INSERT INTO envelopes(id,user_id,title,status,source_pdf_key,source_pdf_filename,source_pdf_size_bytes,page_count,source_pdf_hash) VALUES($1,$2,$3,'draft',$4,'test.pdf',$5,1,$6)`,
    [id, userId, title, key, body.length, hash(body)],
  );
  await db.query(
    `INSERT INTO envelope_pages(id,envelope_id,page_number,width_pt,height_pt) VALUES($1,$2,1,612,792)`,
    [randomUUID(), id],
  );
  const { signers } = await replaceDraftEnvelopeSigners(
    userId,
    id,
    {
      signers: [
        { email: owner, name: ownerName, language: "en" },
        { email: customer, name: "Browser Customer Tester", language: "en" },
      ],
    },
    db,
  );
  await replaceDraftEnvelopeFields(
    userId,
    id,
    {
      fields: signers.map((s, i) => ({
        signerId: s.id,
        height: 0.06,
        page: 1,
        width: 0.27,
        x: 0.12 + 0.4 * i,
        y: 0.54,
        required: true,
        type: "signature",
      })),
    },
    db,
  );
  return { id, firstId: signers[0].id, secondId: signers[1].id };
}

async function invitation(to, title) {
  let link;
  await expect
    .poll(async () => {
      const entries = await readdir(outbox).catch(() => []);
      for (const file of entries.filter((f) => f.endsWith(".json"))) {
        const msg = await readFile(join(outbox, file), "utf8")
          .then(JSON.parse)
          .catch(() => null);
        if (
          msg?.to.includes(to) &&
          msg.template === "signing_invitation" &&
          msg.subject.includes(title)
        ) {
          link = msg.text.match(/https?:\/\/[^\s<>"]+\/sign\/[^\s<>"]+/)?.[0];
          if (link) return true;
        }
      }
      return false;
    })
    .toBe(true);
  return link;
}

async function openFinish(page, link, consent = true) {
  await page.goto(link);
  if (consent) {
    const dialog = page.getByRole("dialog", { name: "Before you sign" });
    await dialog.getByRole("checkbox").click();
    await dialog.getByRole("button", { name: "Agree and continue" }).click();
    await expect(dialog).toBeHidden();
  }
  await page.getByRole("button", { name: "Signature", exact: true }).click();
  await page.getByRole("button", { name: "Apply signature" }).click();
  await page.getByRole("button", { name: "Finish", exact: true }).click();
  return page.getByRole("dialog", { name: "Finish signing?" });
}

try {
  const cert = await syntheticCertificate();
  browser = await chromium.launch(
    process.env.E2E_CHROMIUM_PATH
      ? { executablePath: process.env.E2E_CHROMIUM_PATH }
      : {},
  );
  const desktop = await browser.newContext({
    baseURL,
    userAgent: winUA,
    viewport: { width: 1440, height: 900 },
  });
  const page = await desktop.newPage();
  await start();
  await page.goto("/setup");
  await page
    .getByLabel("Organization name")
    .fill("Isolated Browser Organization");
  await page.getByLabel("Support email").fill("browser-help@example.test");
  await page.getByLabel("Your name").fill(ownerName);
  await page.getByLabel("Your email").fill(owner);
  await page
    .getByLabel("Password")
    .fill("Synthetic local password for browser test 1234");
  await page.getByLabel("Setup token").fill(env.SETUP_TOKEN);
  await page.getByRole("button", { name: "Finish setup" }).click();
  await page.waitForURL(/\/settings#organization/);
  const { id: userId } = (
    await db.query(`SELECT id FROM "user" WHERE email=$1 AND "emailVerified"`, [
      owner,
    ])
  ).rows[0];
  await stop();
  const providerEnv = {
    SIGNING_PROVIDER: "autofirma",
    AUTOFIRMA_TEST_CERT_SHA256: hash(cert.leaf),
    MIXED_SIGNING_PROVIDER_USER_ID: userId,
    MIXED_CERTIFICATE_OPENSSL_PATH: cert.executable,
    MIXED_CERTIFICATE_TRUST_ROOTS_PATH: join(dir, "ca.pem"),
    MIXED_CERTIFICATE_CRLS_PATH: join(dir, "ca.crl"),
  };
  await start({ ...providerEnv, MIXED_SIGNING_V3_ISSUANCE: "on" });
  // Only the actual desktop process is simulated. The PDF and detached CMS
  // go through the real Next routes, signature verification and PostgreSQL.
  await page.exposeFunction("testCms", (digest) => {
    const signedAttributes = buildSignedAttributes({
      certificate: cert.leaf,
      contentDigest: Buffer.from(digest, "base64"),
    });
    return assembleSignedData({
      certificates: [cert.leaf, cert.root],
      signedAttributes,
      signatureAlgorithm: signatureAlgorithmFor(parseCertificate(cert.leaf)),
      signature: sign("sha256", signedAttributes, cert.privateKey),
    }).toString("base64");
  });
  await page.route("**/vendor/autofirma/autoscript.js", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `window.AutoScript={
        setPortRange(){},cargarAppAfirma(){},
        setStickySignatory(value){window.testSticky=value;},
        selectCertificate(p,ok,err){if(!window.testSelect){err();return;}ok(window.testSelect);},
        sign(d,a,f,p,ok,err){window.testParams=p;if(window.testCancel){err();return;}window.testCms(d).then(ok,err);}
      };`,
    }),
  );

  for (const choice of [true, false]) {
    const title = `Mixed browser ${choice ? "choice" : "required"}`;
    const customer = `${choice ? "choice" : "required"}@example.test`;
    const { id, firstId, secondId } = await createDraft(
      userId,
      title,
      customer,
    );
    const state = async () =>
      (
        await db.query(
          `SELECT mixed_certificate_selected AS locked,
      (SELECT count(*)::int FROM provider_signing_sessions WHERE signer_id=s.id) AS sessions FROM signers s WHERE id=$1`,
          [firstId],
        )
      ).rows[0];
    await page.goto(`/envelopes/${id}/review`);
    const picker = page.getByLabel("Signature type");
    await expect(picker).toHaveValue("simple");
    await expect(
      picker.getByRole("option", { name: /first signer must use AutoFirma/ }),
    ).toHaveCount(1);
    await expect(
      picker.getByRole("option", { name: /Let each signer choose/ }),
    ).toHaveCount(choice ? 1 : 0);
    if (!choice) {
      // A stale page cannot issue v3 after the switch is off.
      const blocked = await page.request.post(`/api/envelopes/${id}/send`, {
        data: {
          permittedUseConfirmed: true,
          mixedSigning: {
            mode: "each-signer-chooses",
            providerSignerId: firstId,
            customerSignerId: secondId,
          },
        },
      });
      expect(blocked.status()).toBe(503);
      expect((await blocked.json()).error).toMatch(/v3.*disabled/);
    }
    await picker.selectOption(choice ? "mixed-choice" : "mixed-required");
    await page
      .getByRole("button", { name: "Send envelope", exact: true })
      .click();
    const confirmation = page.getByRole("dialog", {
      name: "Send this envelope?",
    });
    await expect(confirmation).toContainText(
      choice ? "each signer chooses" : "first signer must use AutoFirma",
    );
    await confirmation.getByRole("checkbox").click();
    const sending = page.waitForResponse(
      (res) => new URL(res.url()).pathname === `/api/envelopes/${id}/send`,
    );
    await confirmation.getByRole("button", { name: "Send now" }).click();
    const sent = await sending;
    expect(
      sent.ok(),
      `Web send returned ${sent.status()}: ${await sent.text()}`,
    ).toBe(true);
    await page.waitForURL((url) => url.pathname === `/envelopes/${id}`);
    const policy = (
      await db.query(
        "SELECT mixed_signing_policy AS policy FROM envelopes WHERE id=$1",
        [id],
      )
    ).rows[0].policy;
    expect(policy.version).toBe(choice ? 3 : 2);
    if (choice) {
      await stop();
      await start({ ...providerEnv, MIXED_SIGNING_V3_ISSUANCE: "off" });
    }
    const firstLink = await invitation(owner, title);
    const mobile = await browser.newContext({
      ...devices["iPhone 13"],
      baseURL,
      storageState: await desktop.storageState(),
    });
    const mobilePage = await mobile.newPage();
    const mobileDialog = await openFinish(mobilePage, firstLink);
    await expect(mobileDialog).toContainText(
      /open the same link from your email.*Windows/,
    );
    await expect(
      mobileDialog.getByRole("radio", { name: /AutoFirma/ }),
    ).toHaveCount(0);
    if (choice)
      await expect(
        mobileDialog.getByRole("radio", {
          name: /Simple electronic signature/,
        }),
      ).toBeEnabled();
    else
      await expect(
        mobileDialog.getByRole("button", {
          name: /Continue (?:with|to) AutoFirma/,
        }),
      ).toBeDisabled();
    expect(await state()).toEqual({ locked: false, sessions: 0 });

    const desktopDialog = await openFinish(page, firstLink, false);
    if (choice) {
      await expect(desktopDialog.locator("input:checked")).toHaveCount(0);
      await desktopDialog.getByRole("radio", { name: /AutoFirma/ }).check();
    } else await expect(desktopDialog.getByRole("radio")).toHaveCount(0);
    // Send the same valid submission from the unsupported browser first;
    // the server must refuse it before either writing a session or locking.
    let mobileResponse;
    await page.route(
      "**/provider/start",
      async (route) => {
        try {
          mobileResponse = await mobile.request.post(route.request().url(), {
            data: route.request().postDataJSON(),
          });
          if (
            mobileResponse.status() !== 400 ||
            (await state()).sessions !== 0 ||
            (await state()).locked
          ) {
            await route.abort();
            return;
          }
          await route.continue();
        } catch {
          await route.abort();
        }
      },
      { times: 1 },
    );
    await desktopDialog
      .getByRole("button", { name: /Continue (?:with|to) AutoFirma/ })
      .click();
    await page.waitForURL(/\/sign\/autofirma(?:\?|#)/);
    expect(mobileResponse.status()).toBe(400);
    expect((await mobileResponse.json()).error).toContain(
      "open the same link from your email",
    );
    expect(await state()).toEqual({ locked: choice, sessions: 1 });
    const open = page.getByRole("button", {
      name: choice ? "Open AutoFirma" : "Abrir AutoFirma",
    });
    await page.evaluate(() => {
      window.testCancel = true;
    });
    await open.click();
    await expect(
      page.getByRole("alert").filter({
        hasText: choice ? "Signing was canceled" : "La firma se canceló",
      }),
    ).toBeVisible();
    const retryDialog = await openFinish(mobilePage, firstLink, false);
    await expect(
      retryDialog.getByRole("radio", { name: /Simple electronic signature/ }),
    ).toHaveCount(0);
    expect(await state()).toEqual({ locked: choice, sessions: 1 });
    await page.evaluate(() => {
      window.testCancel = false;
    });
    await open.click();
    await page.waitForURL(/\/sign\/[^/]+\/done/);
    await mobile.close();

    const customerCtx = await browser.newContext({
      ...devices["iPhone 13"],
      baseURL,
    });
    const customerPage = await customerCtx.newPage();
    const customerDialog = await openFinish(
      customerPage,
      await invitation(customer, title),
    );
    await customerDialog
      .getByRole("radio", { name: /Simple electronic signature/ })
      .check();
    await customerDialog
      .getByRole("button", { name: "Confirm simple signature" })
      .click();
    await customerPage.waitForURL(/\/sign\/[^/]+\/done/);
    expect(
      (await db.query("SELECT status FROM envelopes WHERE id=$1", [id])).rows[0]
        .status,
    ).toBe("completed");
    await customerCtx.close();
    await page.goto(`/envelopes/${id}`);
    await expect(
      page.getByText(
        choice
          ? "Mixed signatures: each signer chooses how to sign"
          : "Mixed signatures: first signer uses AutoFirma; second signer chooses how to sign",
        { exact: true },
      ),
    ).toBeVisible();
    console.log(
      `OK policy v${policy.version}: ${choice ? "issued on and completed after switching off" : "v3 hidden and rejected; v2 sent and completed with v3 off"}; mobile refusal without fixation, simulated desktop AutoFirma and mobile simple second turn`,
    );
  }

  // The Windows chooser and one successful handoff response are stand-ins.
  // The real Next start route rejects the synthetic untrusted leaf; the
  // separately isolated HTTP/PostgreSQL test covers a valid completion.
  const v4 = await createDraft(userId, "Mixed browser v4", "v4@example.test");
  const firstLink = await issueSigningLink({}, { env });
  const writer = await db.connect();
  try {
    await writer.query("BEGIN");
    await writer.query(
      "SELECT set_config('signudoc.mixed_signing_writer', '4', true)",
    );
    const policy = {
      version: 4,
      senderUserId: userId,
      providerSignerId: v4.firstId,
      customerSignerId: v4.secondId,
      providerAccountEmail: owner,
      providerAccountName: ownerName,
      providerCertificateSha256: hash(cert.leaf),
      customerIdentityCommitment: commitMixedIdentity(
        Buffer.alloc(32, 66),
        { envelopeId: v4.id, signerId: v4.secondId },
        "00000000T",
      ),
    };
    await writer.query(
      "UPDATE envelopes SET status='sent', signature_level='advanced', signature_provider='autofirma', delivery='email', sent_at=$3, mixed_signing_policy=$2 WHERE id=$1",
      [v4.id, policy, Math.floor(Date.now() / 1000)],
    );
    await writer.query(
      "UPDATE signers SET status='notified', signing_token_hash=$2, signing_token_expires_at=$3 WHERE id=$1",
      [v4.firstId, firstLink.tokenHash, firstLink.exp],
    );
    await writer.query("COMMIT");
  } finally {
    await writer.query("ROLLBACK");
    writer.release();
  }
  const simple = /Simple electronic signature/;
  const first = await openFinish(page, firstLink.url);
  await first.getByRole("radio", { name: simple }).check();
  await first.getByRole("button", { name: "Confirm simple signature" }).click();
  await page.waitForURL(/\/sign\/[^/]+\/done/);
  const secondLink = await invitation("v4@example.test", "Mixed browser v4");
  const second = await openFinish(page, secondLink);
  const choose = second.getByRole("radio", { name: /AutoFirma/ });
  const click = second.getByRole("button", { name: "Continue with AutoFirma" });
  const startRequests = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/provider/start")) startRequests.push(request);
  });
  await choose.check();
  await click.click();
  await expect(second.getByRole("alert")).toContainText(
    "No certificate was selected",
  );
  expect(startRequests.length).toBe(0);
  await page.evaluate((leaf) => {
    window.testSelect = leaf;
  }, cert.leaf.toString("base64"));
  await click.click();
  await expect(second.getByRole("alert")).toContainText(
    "This certificate could not be verified",
  );
  expect(startRequests.length).toBe(1);
  expect(startRequests[0].postDataJSON().autoFirmaSelectedCertificate).toBe(
    cert.leaf.toString("base64"),
  );
  expect(await page.evaluate(() => window.testSticky)).toBe(false);
  const v4State = async () =>
    (
      await db.query(
        "SELECT mixed_certificate_selected AS locked, (SELECT count(*)::int FROM provider_signing_sessions WHERE signer_id=s.id) AS sessions FROM signers s WHERE id=$1",
        [v4.secondId],
      )
    ).rows[0];
  expect(await v4State()).toEqual({ locked: false, sessions: 0 });

  const pin = hash(cert.leaf);
  const challenge = new URLSearchParams({
    state: "A".repeat(32),
    digest: Buffer.alloc(32).toString("base64"),
    pin,
  });
  await page.route(
    "**/provider/start",
    (route) =>
      route.fulfill({
        json: { redirectUrl: `${baseURL}/sign/autofirma?lang=en#${challenge}` },
      }),
    { times: 1 },
  );
  await click.click();
  await page.waitForURL(/\/sign\/autofirma/);
  await page.evaluate(() => {
    window.testCancel = true;
  });
  await page.getByRole("button", { name: "Open AutoFirma" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Signing was canceled" }),
  ).toBeVisible();
  expect(await page.evaluate(() => window.testParams)).toContain(
    `filters=thumbprint:SHA-256:${pin}`,
  );
  expect(await page.evaluate(() => window.testSticky)).toBe(false);
  expect(await v4State()).toEqual({ locked: false, sessions: 0 });
  const retry = await openFinish(page, secondLink, false);
  await retry.getByRole("radio", { name: simple }).check();
  await retry.getByRole("button", { name: "Confirm simple signature" }).click();
  await page.waitForURL(/\/sign\/[^/]+\/done/);
  expect(
    (await db.query("SELECT status FROM envelopes WHERE id=$1", [v4.id]))
      .rows[0].status,
  ).toBe("completed");
  console.log(
    "OK policy v4: browser chooser cancellation and untrusted leaf do not lock; exact filter on handoff; explicit simple completion",
  );
} finally {
  await browser?.close();
  await stop();
  await db.end();
}
