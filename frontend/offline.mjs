import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
const root = process.argv[2] || "dist";
const files = [
  "/app",
  "/manifest.webmanifest",
  "/bear.svg",
  "/bear-192.png",
  "/bear-512.png",
  ...Array.from(
    readFileSync(root + "/index.html", "utf8").matchAll(
      /"(\/assets\/[^"]+\.(?:css|js))"/g,
    ),
    (m) => m[1],
  ),
];
const hash = createHash("sha256");
for (const f of files)
  hash.update(readFileSync(f === "/app" ? root + "/index.html" : root + f));
const source = readFileSync("sw.js", "utf8");
writeFileSync(
  root + "/sw.js",
  "const version='bear-app-" +
    hash.update(source).digest("hex").slice(0, 16) +
    "', files=" +
    JSON.stringify(files) +
    ";\n" +
    source,
);
