const cloudExe = process.env.BEAR_CLOUD;
if (!cloudExe) throw new Error("请将 BEAR_CLOUD 设为测试用 Cloud 程序路径");
// Test-only Wails overlay + two isolated browser profiles, one real sync service.
// Neither the test driver nor the browsers write directly to the data files.
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { chromium, webkit, devices } = require("playwright");
const { setTimeout: delay } = require("node:timers/promises");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "bear-cross-"));
const out = process.env.BEAR_SHOTS || root;
const addr = "127.0.0.1:19671";
const base = "http://" + addr;
const user = "journey",
  pass = "journey-test-local-123";
const browsers = [],
  processes = [],
  events = [];
const cloud = path.join(root, "cloud-data", "bearlist.json");
const states = () => JSON.parse(fs.readFileSync(cloud, "utf8")).items;
const log = (msg) => {
  events.push(msg);
  console.log("PASS", msg);
};
function launch(exe, env) {
  const child = spawn(path.resolve(exe), [], {
    windowsHide: true,
    cwd: root,
    stdio: "ignore",
    env: { ...process.env, ...env },
  });
  child.on("error", (err) => {
    child.failure = err;
  });
  processes.push(child);
}
async function wait(message, read, ms = 60000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    for (const child of processes) {
      if (child.failure) throw child.failure;
      if (child.exitCode !== null)
        throw Error("QA process exited " + child.exitCode);
    }
    try {
      if (await read()) return log(message);
    } catch (e) {
      if (
        !["ENOENT", "EPERM", "EBUSY", "ECONNREFUSED"].includes(
          e.code || e.cause?.code,
        )
      )
        throw e;
    }
    await delay(180);
  }
  throw Error("timeout: " + message);
}
const match = (items, title) => items.find((i) => i.title === title);
async function client(engine, name) {
  const browser = await engine.launch(
    engine === chromium ? { channel: "msedge" } : {},
  );
  browsers.push(browser);
  const ctx = await browser.newContext({ ...devices[name], locale: "zh-CN" });
  const p = await ctx.newPage();
  const traffic = require("./sync-traffic.cjs")(p, base);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(22000);
  p.setDefaultNavigationTimeout(60000);
  const byTitle = (title) => p.locator(".task").filter({ hasText: title });
  const open = async () => {
    await p.locator(".phoneTabs").getByText("更多").tap();
    await p.getByText("设置与同步").tap();
  };
  const close = () => p.locator('.dialog [title="关闭"]').tap();
  const sync = async () => {
    await open();
    const [response] = await Promise.all([
      traffic.next(),
      p.getByRole("button", { name: "立即同步" }).tap(),
    ]);
    assert.equal(response.status(), 200);
    await p
      .locator(".accountBox")
      .getByText(/上次同步/)
      .waitFor();
    await close();
  };
  const create = async (title, note) => {
    await p.locator("#quick").fill(title);
    await p.locator('[title="保存任务"]').tap();
    await p.getByLabel("备注", { exact: true }).fill(note);
    await p.locator('[title="关闭详情"]').tap();
  };
  const login = async () => {
    const account = p.locator("[name=username]");
    await account.clear();
    await account.pressSequentially(user);
    await p.locator("[name=password]").fill(pass);
    assert.equal(await account.inputValue(), user);
    await p.locator(".enter").tap();
    await p.locator("#quick").waitFor();
  };
  // Let the initial login options settle before filling the WebKit form.
  const [options] = await Promise.all([
    p.waitForResponse((r) => r.url() === base + "/auth/options", {
      timeout: 90000,
    }),
    p.goto(base + "/app", { waitUntil: "load" }),
  ]);
  assert.equal(options.status(), 200);
  await login();
  await byTitle("电脑端发起复核").waitFor();
  await open();
  await p.getByText(/上次同步/).waitFor();
  await p.getByLabel("同步方式").selectOption("0");
  await close();
  log(name + " / " + browser.version() + " received native task");
  return { ctx, p, create, byTitle, login, sync, errors };
}
async function run() {
  launch(cloudExe, {
    BEAR_DATA: path.join(root, "cloud-data"),
    BEAR_USER: user,
    BEAR_PASSWORD: pass,
    BEAR_USERS: "{}",
    BEAR_DOMAIN: "",
    BEAR_ADDR: addr,
  });
  await wait("isolated server ready", async () => {
    const res = await fetch(base + "/app");
    await res.text();
    return res.ok;
  });
  launch(process.env.BEAR_JOURNEY || ".tools/journey-preview.exe", {
    APPDATA: root,
    BEAR_CLIENT_URL: base,
  });
  await wait("Wails created a task via WebView2", () =>
    match(states(), "电脑端发起复核"),
  );
  const a = await client(chromium, "Galaxy S24");
  const b = await client(webkit, "iPhone 15 Pro Max");
  await a.p.waitForFunction(() => navigator.serviceWorker.controller);
  await a.ctx.setOffline(true);
  await a.create("离线整理图纸", "离线已保存");
  await a.p.reload({ waitUntil: "domcontentloaded" });
  await a.login();
  await a.byTitle("离线整理图纸").waitFor();
  assert.equal(match(states(), "离线整理图纸"), undefined);
  log("Android profile preserved unsynced work across offline reload");
  await b.create("现场复核进度", "第二台设备");
  await b.byTitle("电脑端发起复核").locator("select").selectOption("3");
  await b.sync();
  const interim = states();
  assert.equal(match(interim, "电脑端发起复核").priority, 3);
  assert.equal(match(interim, "现场复核进度").note, "第二台设备");
  assert.equal(match(interim, "离线整理图纸"), undefined);
  log(
    "iPhone profile uploaded task and flag while other device remained offline",
  );
  await a.ctx.setOffline(false);
  await a.sync();
  await a.byTitle("现场复核进度").waitFor();
  assert.equal(
    await a.byTitle("电脑端发起复核").locator("select").inputValue(),
    "3",
  );
  await wait(
    "native editor read offline note, updated it and completed other task",
    () => {
      const items = states();
      return (
        match(items, "离线整理图纸")?.note === "电脑已核对" &&
        match(items, "现场复核进度")?.done
      );
    },
  );
  // Go omits empty optional fields. Compare business data, not wire defaults.
  const records = (rows) =>
    rows
      .map((r) =>
        Object.fromEntries(
          Object.entries(r).filter(
            ([field, v]) =>
              ["id", "kind", "rev", "created", "updated", "title"].includes(
                field,
              ) ||
              (Array.isArray(v)
                ? v.length > 0
                : v !== false && v !== 0 && v !== ""),
          ),
        ),
      )
      .sort((a, b) => a.id.localeCompare(b.id));
  const final = states();
  assert.equal(final.length, 3);
  assert.equal(match(final, "电脑端发起复核").priority, 3);
  assert.equal(match(final, "现场复核进度").note, "第二台设备");
  for (const [key, c] of [
    ["android", a],
    ["ios", b],
  ]) {
    await c.sync();
    assert.equal(await c.p.locator(".task").count(), 3);
    await c.byTitle("现场复核进度").locator(".tick.checked").waitFor();
    assert.equal(
      await c.byTitle("电脑端发起复核").locator("select").inputValue(),
      "3",
    );
    const saved = await c.p.evaluate(async (account) => {
      return new Promise((resolve, reject) => {
        const req = indexedDB.open("bear-mobile");
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          try {
            const read = db
              .transaction("lists", "readonly")
              .objectStore("lists")
              .get("account:" + account);
            read.onerror = () => reject(read.error);
            read.onsuccess = () => resolve(read.result);
          } catch (e) {
            reject(e);
          } finally {
            db.close();
          }
        };
      });
    }, user);
    assert.deepEqual(records(JSON.parse(saved).items), records(final));
    await c.p.screenshot({ path: path.join(out, "journey-" + key + ".png") });
    await c.byTitle("离线整理图纸").tap();
    assert.equal(
      await c.p.getByLabel("备注", { exact: true }).inputValue(),
      "电脑已核对",
    );
    assert.deepEqual(c.errors, []);
    log(key + " sees 3 distinct tasks, desktop note and completion");
  }
  const sessionDir = path.join(root, "BearList", "profiles");
  assert.equal(fs.readdirSync(sessionDir).length, 1);
  const desktopFile = path.join(
    sessionDir,
    fs.readdirSync(sessionDir)[0],
    "data.json",
  );
  const desktop = JSON.parse(fs.readFileSync(desktopFile, "utf8")).items;

  assert.equal(new Set(states().map((r) => r.id)).size, 3);
  assert.deepEqual(records(desktop), records(final));
  assert.deepEqual(records(final), records(states()));
  log(
    "same 3 tasks, business fields and revisions in both IndexedDB stores, Windows data.json and server",
  );
  fs.writeFileSync(
    path.join(out, "cross-device.json"),
    JSON.stringify(
      {
        events,
        win: "WebView2",
        checkedAt: new Date().toISOString(),
        profiles: ["Galaxy S24", "iPhone 15 Pro Max"],
        revisionsChecked: final.length,
        engine: browsers.map((b) => b.version()),
        serverSHA256: require("node:crypto")
          .createHash("sha256")
          .update(fs.readFileSync(cloudExe))
          .digest("hex"),
      },
      null,
      2,
    ),
  );
}
run()
  .catch(async (e) => {
    console.error(e);
    process.exitCode = 1;
    for (const browser of browsers) {
      const p = browser.contexts()[0]?.pages()[0];
      if (p)
        await p
          .screenshot({
            path: path.join(
              out,
              "cross-error-" + browser.browserType().name() + ".png",
            ),
          })
          .catch(() => {});
    }
  })
  .finally(async () => {
    for (const child of processes.reverse())
      if (child.exitCode === null) child.kill();
    await Promise.all(browsers.map((b) => b.close()));
  });
