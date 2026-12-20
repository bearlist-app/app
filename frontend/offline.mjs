import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
const root = process.argv[2] || "dist";
const files = [
  "/app",
  "/manifest.webmanifest",
  "/bear.svg",
  "/bear-192.png",
  "/bear-512.png",
  // Include lazy chunks too. Fonts are fetched on demand.
  ...readdirSync(root + "/assets")
    .filter((f) => /\.(css|js)$/.test(f))
    .sort()
    .map((f) => "/assets/" + f),
];
const manifest = {};
for (const file of files) {
  const bytes = readFileSync(root + (file === "/app" ? "/index.html" : file));
  manifest[file] =
    "sha256-" + createHash("sha256").update(bytes).digest("base64");
}
const source = readFileSync("sw.js", "utf8");
const hash = createHash("sha256")
  .update(JSON.stringify(manifest))
  .update(source);
const version = "bear-app-" + hash.digest("hex").slice(0, 16);
writeFileSync(
  root + "/sw.js",
  "const version=" +
    JSON.stringify(version) +
    ", manifest=" +
    JSON.stringify(manifest) +
    ";\n" +
    source,
);
