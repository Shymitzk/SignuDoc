import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";

const blob = "dc9401987c4cd6834cefbb68ec1adee038557f5b";
const directory = new URL("../public/vendor/autofirma/", import.meta.url);
const response = await fetch(
  "https://api.github.com/repos/ctt-gob-es/clienteafirma/git/blobs/" + blob,
  {
    headers: { accept: "application/vnd.github.raw+json" },
    signal: AbortSignal.timeout(20_000),
  },
);

if (!response.ok) {
  throw new Error("Could not download AutoScript (" + response.status + ").");
}

const script = Buffer.from(await response.arrayBuffer());
const hash = createHash("sha1")
  .update("blob " + script.length + "\0")
  .update(script)
  .digest("hex");

if (hash !== blob) {
  throw new Error(
    "The downloaded AutoScript does not match the selected Git blob.",
  );
}

await mkdir(directory, { recursive: true });
await writeFile(new URL("autoscript.js", directory), script);
console.log(
  "Installed the official AutoScript 1.10.1 for the AutoFirma pilot.",
);
