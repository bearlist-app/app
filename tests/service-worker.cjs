// Run after npm run build:client, with playwright on NODE_PATH.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createServer } = require("node:http");
const { execFileSync } = require("node:child_process");
const { once } = require("node:events");

const frontend = path.resolve(__dirname, "../frontend");
const original = path.join(frontend, "dist-client");
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
};
async function test() {
  const next = fs.mkdtempSync(
    path.join(require("node:os").tmpdir(), "bear-update-"),
  );
  let root = process.env.BEAR_PREVIOUS_DIST || original;
  let broken = false,
    outage = false;
  let browser;
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/auth/options") return res.end('{"qr":true}');
    const file = url.pathname === "/app" ? "/index.html" : url.pathname;
    if (outage || (broken && file.endsWith(".css"))) {
      res.writeHead(503);
      return res.end();
    }
    const name = path.join(root, file);
    if (
      !name.startsWith(root + path.sep) ||
      !fs.statSync(name, { throwIfNoEntry: false })?.isFile()
    ) {
      res.writeHead(404);
      return res.end();
    }
    res.setHeader("Content-Type", types[path.extname(file)] || "text/plain");
    res.end(fs.readFileSync(name));
  });
  try {
    for (const dir of ["", "assets"]) {
      if (dir) fs.mkdirSync(path.join(next, dir));
      for (const name of fs.readdirSync(path.join(original, dir))) {
        if (!types[path.extname(name)] || name.endsWith(".woff2")) continue;
        fs.copyFileSync(
          path.join(original, dir, name),
          path.join(next, dir, name),
        );
      }
    }
    const html = path.join(next, "index.html");
    const src = fs.readFileSync(html, "utf8");
    const entry = src.match(/src="(\/assets\/[^"]+\.js)"/)[1];
    fs.renameSync(path.join(next, entry), path.join(next, "assets/upgrade.js"));
    fs.writeFileSync(
      html,
      src.replace(entry, "/assets/upgrade.js").replace("<title>", "<title>v2 "),
    );
    execFileSync(process.execPath, ["offline.mjs", next], { cwd: frontend });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = "http://127.0.0.1:" + server.address().port;
    console.log("Testing two builds at", base);
    browser = await chromium.launch({
      channel: process.env.BEAR_BROWSER_CHANNEL,
    });
    const context = await browser.newContext({ baseURL: base });
    const p = await context.newPage();
    p.setDefaultTimeout(8500);
    await p.goto("/app");
    await p.waitForFunction(() => navigator.serviceWorker.controller);
    await p.evaluate(async () => {
      localStorage.setItem("bear-offline", "fixture");
      const unrelated = await caches.open("another-app");
      await unrelated.put("/user", new Response("keep"));
      await new Promise((resolve, reject) => {
        const open = indexedDB.open("bear-mobile", 1);
        open.onupgradeneeded = () => open.result.createObjectStore("lists");
        open.onsuccess = () => {
          const tx = open.result.transaction("lists", "readwrite");
          tx.objectStore("lists").put("unsynced", "account:test");
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onabort = reject;
        };
      });
    });
    const edit = await context.newPage();
    await edit.goto("/app");
    const field = edit.locator("[autocomplete=username]");
    await field.fill("editing");
    const old = await p.title();
    const idle = await context.newPage();
    await idle.goto("/app");
    await idle.locator("[autocomplete=username]").waitFor();
    const previous = await edit.evaluate(async () =>
      (await caches.keys()).find((name) => name.startsWith("bear-app-")),
    );
    root = next;
    if (process.env.BEAR_PREVIOUS_DIST)
      await edit.evaluate(async () =>
        (await navigator.serviceWorker.ready).update(),
      );
    else {
      await p.reload();
      assert.notEqual(
        await p.title(),
        old,
        "online navigation reused old HTML",
      );
    }
    // Both workers can be present briefly. Poll the resolved state, not a
    // Promise or the old controller's "activated" flag alone.
    const upgraded = () =>
      edit.evaluate(async (name) => {
        const keys = await caches.keys();
        return (
          !keys.includes(name) &&
          !!(await caches.match("/assets/upgrade.js")) &&
          navigator.serviceWorker.controller?.state === "activated"
        );
      }, previous);
    const deadline = Date.now() + 15000;
    while (!(await upgraded()) && Date.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 150));
    assert(await upgraded(), "new offline cache did not take over");
    if (!process.env.BEAR_PREVIOUS_DIST)
      await idle.waitForFunction(() => document.title.startsWith("v2 "), null, {
        timeout: 8000,
      });
    else await p.reload();
    assert.equal(await field.inputValue(), "editing");
    outage = true;
    await p.reload();
    await p.locator("[autocomplete=username]").waitFor();
    assert.match(await p.title(), /^v2 /);
    outage = false;
    root = original;
    broken = true;
    await p.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      await reg.update().catch(() => {});
      if (reg.installing)
        await new Promise((resolve) => {
          const sw = reg.installing;
          sw.addEventListener("statechange", () => {
            if (sw.state !== "installing") resolve();
          });
        });
    });
    await context.setOffline(true);
    await p.reload();
    await p.locator("[autocomplete=username]").waitFor();
    assert.match(await p.title(), /^v2 /);
    await p.evaluate(async () => {
      if (
        localStorage.getItem("bear-offline") !== "fixture" ||
        !(await caches.match("/user"))
      )
        throw Error("storage lost");
      if (await caches.match("/auth/options")) throw Error("API cached");
      await new Promise((resolve, reject) => {
        const open = indexedDB.open("bear-mobile");
        open.onsuccess = () => {
          const req = open.result
            .transaction("lists")
            .objectStore("lists")
            .get("account:test");
          req.onsuccess = () =>
            req.result === "unsynced"
              ? resolve()
              : reject(Error("local edit lost"));
        };
        open.onerror = reject;
      });
    });
    console.log(
      "PASS update, multi-tab edits, failed install, 503, offline restart and persisted data",
    );
  } finally {
    await browser?.close();
    server.close();
    fs.rmSync(next, { recursive: true, force: true });
  }
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
