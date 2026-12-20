const cloudExe = process.env.BEAR_CLOUD;
if (!cloudExe) throw new Error("请将 BEAR_CLOUD 设为测试用 Cloud 程序路径");
// Advance the browser clock while counting real requests to a disposable server.
// The brief allowance on either side of a tick accommodates slow CI WebViews.
const assert = require("node:assert/strict");
const { chromium, webkit, devices } = require("playwright");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bear-schedule-"));
const kit = process.env.BEAR_ENGINE === "webkit";
const engine = kit ? webkit : chromium;
const report = { simulation: true, engine: engine.name(), checks: [] };
const password = "schedule-local-qa-123";
const addr = "127.0.0.1:" + (kit ? 19591 : 19592);
const proc = require("node:child_process").spawn(path.resolve(cloudExe), [], {
  cwd: dir,
  windowsHide: true,
  stdio: "ignore",
  env: {
    ...process.env,
    BEAR_DATA: path.join(dir, "cloud-data"),
    BEAR_USER: "schedule",
    BEAR_PASSWORD: password,
    BEAR_USERS: "{}",
    BEAR_ADDR: addr,
    BEAR_DOMAIN: "",
  },
});
const print = (msg) => {
  console.log("PASS", msg);
  report.checks.push(msg);
};
(async () => {
  const browser = await engine.launch(
    !kit && process.platform === "win32" ? { channel: "msedge" } : {},
  );
  try {
    report.version = browser.version();
    const p = await browser.newPage({
      ...devices[kit ? "iPhone 14 Pro" : "Pixel 9"],
      locale: "zh-CN",
    });
    p.setDefaultTimeout(22000);
    p.setDefaultNavigationTimeout(60000);
    const issues = [];
    p.on("pageerror", (e) => issues.push(e.message));
    await p.clock.install();
    const { counts, next } = require("./sync-traffic.cjs")(p, "http://" + addr);
    const advance = async (ms) => {
      await p.clock.fastForward(ms);
      await p.waitForTimeout(250);
    };
    const idle = async () => p.getByText(/上次同步/).waitFor();
    const signIn = async () => {
      await p.locator("[name=username]").fill("schedule");
      await p.locator("[name=password]").fill(password);
      await p.locator(".enter").tap();
      await p.locator("#quick").waitFor();
    };
    const settings = async () => {
      await p.locator(".phoneTabs").getByText("更多").tap();
      await p.getByText("设置与同步").tap();
    };
    await p.goto("http://" + addr + "/app", { waitUntil: "domcontentloaded" });
    await signIn();
    await settings();
    await idle();
    const select = p.getByLabel("同步方式");
    assert.equal(await select.inputValue(), "-1");
    for (const n of [1, 5, 15, 30, 60]) {
      await select.selectOption("" + n);
      const baseline = counts.delta;
      // The scheduler spreads requests over 90-110% of the chosen interval.
      await advance(n * 54000 - 1000);
      assert.equal(counts.delta, baseline, "early or stale interval " + n);
      const res = next();
      await advance(n * 12000 + 2000);
      assert.equal((await res).status(), 200);
      await idle();
      assert.equal(
        counts.delta,
        baseline + 1,
        "multiple interval requests " + n,
      );
      assert.equal(counts.legacy, 0);
      print(n + " minute interval, one delta request, no previous timer");
    }
    await select.selectOption("0");
    const manual = { ...counts };
    await advance(2 * 3600000);
    assert.deepEqual(counts, manual);
    await p.reload({ waitUntil: "domcontentloaded" });
    await signIn();
    await settings();
    assert.equal(await select.inputValue(), "0");
    await advance(3600000);
    assert.deepEqual(counts, manual);
    print("manual mode survives reload without task traffic");
    await p.getByRole("button", { name: "立即同步" }).tap();
    await idle();
    assert.equal(counts.delta, manual.delta + 1);
    print("explicit sync performs a single delta request");
    await select.selectOption("1");
    await p.getByRole("button", { name: "退出登录" }).tap();
    await p.locator(".loginPage").waitFor();
    const signedOut = { ...counts };
    await advance(3600000);
    assert.deepEqual(counts, signedOut);
    assert.deepEqual(issues, []);
    print("no sync after sign out");
    fs.writeFileSync(
      path.join(
        process.env.BEAR_SHOTS || dir,
        "schedule-" + engine.name() + ".json",
      ),
      JSON.stringify(report, null, 2),
    );
  } finally {
    await browser.close();
  }
})()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => proc.kill());
