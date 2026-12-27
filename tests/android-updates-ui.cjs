// Same test Cloud and Playwright setup as mobile.cjs. Serve the APK assets
// from this checkout, including a stub for the WebView-only catalog route.
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const dir = fs.mkdtempSync(
  path.join(require("node:os").tmpdir(), "apk-updates-"),
);
const origin = "http://127.0.0.1:19221";
const password = "android-test-local-only";
const cloud = spawn(path.resolve(process.env.BEAR_CLOUD), [], {
  cwd: dir,
  windowsHide: true,
  env: {
    ...process.env,
    BEAR_ADDR: new URL(origin).host,
    BEAR_DATA: dir,
    BEAR_USER: "test",
    BEAR_PASSWORD: password,
    BEAR_DOMAIN: "",
    BEAR_USERS: "",
  },
});
const assets = path.resolve(__dirname, "../frontend/dist-client");
const latest = {
  Platform: "android",
  ID: "a".repeat(48),
  Version: "2.2.14",
  Build: 20214,
  Name: "BearList-2.2.14-android.apk",
  Reason: "",
};
(async () => {
  const browser = await chromium.launch(
    process.platform === "win32" ? { channel: "msedge" } : {},
  );
  try {
    const p = await browser.newPage({
      viewport: { width: 390, height: 844 },
      userAgent: "Android BearListUpdates/20213 BearListAndroid/2.2.13",
      hasTouch: true,
      isMobile: true,
    });
    p.setDefaultTimeout(10000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    let checks = 0,
      response = { json: [latest] };
    await p.route("**/*", (r) => {
      const url = new URL(r.request().url());
      if (url.origin !== origin) return r.abort();
      if (url.pathname === "/__bearlist/android-updates") {
        checks++;
        assert.equal(r.request().headers().authorization, undefined);
        return r.fulfill(response);
      }
      if (url.pathname === "/app" || url.pathname.startsWith("/assets/"))
        return r.fulfill({
          path: path.join(
            assets,
            url.pathname === "/app" ? "index.html" : url.pathname,
          ),
        });
      return r.continue();
    });
    await p.goto(origin + "/app");
    const banner = p.getByRole("region", { name: "更新提醒" });
    await banner.getByText("发现新版本 2.2.14").waitFor();
    assert.equal(checks, 1);
    await p.locator("[name=username]").fill("test");
    await p.locator("[name=password]").fill(password);
    await p.locator(".enter").tap();
    await p.locator("#quick").waitFor();
    const sizes = [
      [320, 568],
      [390, 844],
      [740, 360],
      [1024, 768],
    ];
    const verify = async (box, w, h) => {
      await p.setViewportSize({ width: w, height: h });
      await box.scrollIntoViewIfNeeded();
      const b = await box.boundingBox();
      assert.ok(
        b &&
          b.x >= -1 &&
          b.y >= -1 &&
          b.x + b.width <= w + 1 &&
          b.y + b.height <= h + 1,
        JSON.stringify(b),
      );
      assert.ok(
        await box.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      );
      if (box === banner) {
        const nav = await p.locator(".phoneTabs").boundingBox();
        if (nav) assert.ok(b.y + b.height <= nav.y + 1);
      }
      const action = await box.getByText("去更新").boundingBox();
      assert.ok(action && action.height >= 44);
      if (process.env.BEAR_SHOTS)
        await p.screenshot({
          path: path.join(
            process.env.BEAR_SHOTS,
            (box === banner ? "notice" : "settings") + w + ".png",
          ),
        });
    };
    for (const [w, h] of sizes) await verify(banner, w, h);
    await p.setViewportSize({ width: 390, height: 844 });
    await p.locator("#quick").focus();
    await banner.waitFor({ state: "hidden" });
    await p.locator("#quick").blur();
    await banner.waitFor();
    await banner.getByLabel("稍后提醒").tap();
    assert.equal(await banner.count(), 0);
    await p.locator(".phoneTabs").getByText("更多").tap();
    await p.getByRole("button", { name: "设置与同步" }).tap();
    const settings = p.getByRole("region", { name: "软件更新" });
    await settings.getByText("去更新").waitFor();
    for (const [w, h] of sizes) await verify(settings, w, h);
    response = { status: 503, body: "" };
    const check = settings.getByRole("button", {
      name: "检查更新",
      exact: true,
    });
    await check.tap();
    await settings.getByText(/联网后重试/).waitFor();
    response = { json: [{ ...latest, Reason: "withdrawn" }] };
    await check.tap();
    await settings.getByText("当前已是最新版本").waitFor();
    assert.equal(await settings.getByText("去更新").count(), 0);
    assert.deepEqual(errors, []);
    console.log(
      "Android login, workspace, notification, settings, offline retry and withdrawal OK",
      sizes,
    );
  } finally {
    await browser.close();
  }
})()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => cloud.kill());
