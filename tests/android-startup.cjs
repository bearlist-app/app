// Run after build:client with Playwright on NODE_PATH. BEAR_ASSETS may
// point to the assets directory extracted from a signed APK.
const { chromium } = require("playwright");
const path = require("node:path");
const assert = require("node:assert/strict");
const assets =
  process.env.BEAR_ASSETS || path.resolve(__dirname, "../frontend/dist-client");
const home = "https://android.test/app";

async function run(browser, mode) {
  const page = await browser.newPage({
    viewport: { width: 360, height: 780 },
    isMobile: true,
    hasTouch: true,
    userAgent:
      "Android BearListMic/1 BearListUpdates/20216 BearListAndroid/2.2.16",
    serviceWorkers: "block",
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  if (mode === "legacy")
    await page.addInitScript(() => {
      delete Object.hasOwn;
      delete AbortSignal.timeout;
    });
  let broken = mode === "missing";
  await page.route("**/*", (route) => {
    const { pathname: p, origin } = new URL(route.request().url());
    if (origin !== new URL(home).origin) return route.abort();
    if (p === "/app")
      return route.fulfill({ path: path.join(assets, "index.html") });
    if (
      /^\/(assets\/[a-zA-Z0-9._-]+|bear\.svg|bear-(192|512)\.png|manifest\.webmanifest)$/.test(
        p,
      )
    ) {
      if (broken && p.endsWith(".js") && p !== "/assets/android-startup.js")
        return route.abort();
      return route.fulfill({ path: path.join(assets, p) });
    }
    if (p === "/__bearlist/android-updates") return route.fulfill({ json: [] });
    if (p === "/auth/options" && route.request().method() === "POST")
      return route.fulfill({ json: { remember: true } });
    if (p === "/auth/password")
      return route.fulfill({ json: { user: "test", password: "test-only" } });
    if (p === "/account")
      return route.fulfill({ json: { service: "bearlist", user: "test" } });
    if (p === "/sync/changes" || p === "/bearlist.json")
      return route.fulfill({ status: 404 });
    return route.fulfill({ json: {} });
  });
  const shot = async (name) => {
    if (process.env.BEAR_SHOTS)
      await page.screenshot({
        path: path.join(process.env.BEAR_SHOTS, "startup-" + name + ".png"),
      });
  };
  await page.goto(home);
  if (broken) {
    const retry = page.getByRole("button", { name: "重新打开" });
    await retry.waitFor({ timeout: 10000 });
    await shot(mode);
    broken = false;
    await retry.click();
  }
  try {
    await page.locator("[name=username]").waitFor({ timeout: 4000 });
    await page.locator("[name=password]").waitFor({ timeout: 4000 });
    await page.locator(".remember").waitFor({ timeout: 4000 });
  } catch (e) {
    await shot(mode + "-failed");
    console.error({
      mode,
      errors,
      root: await page.locator("#root").innerText(),
    });
    throw e;
  }
  assert.deepEqual(errors, []);
  if (mode !== "missing") await shot(mode);
  await page.locator("[name=username]").fill("test");
  await page.locator("[name=password]").fill("test-only");
  await page.locator(".enter").tap();
  await page.locator("#quick").waitFor({ timeout: 5000 });
  await page.locator(".phoneTabs").getByText("更多").tap();
  await page
    .locator(".toolsGrid")
    .getByRole("button", { name: /AI 助手/ })
    .waitFor({ timeout: 3000 });
  assert.deepEqual(errors, []);
  await page.close();
  console.log("Android startup OK", mode);
}
(async () => {
  const browser = await chromium.launch(
    process.platform === "win32" ? { channel: "msedge" } : {},
  );
  try {
    for (const mode of ["modern", "legacy", "missing"])
      await run(browser, mode);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
