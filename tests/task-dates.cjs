// 先执行 npm --prefix frontend run build:client。用隔离的本地预览数据检查新任务日期。
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium, webkit } = require("playwright");

const root = path.resolve(__dirname, "../frontend/dist-client");
const kit = process.env.BEAR_ENGINE === "webkit";
const shots = process.env.BEAR_SHOTS;
(async () => {
  const browser = kit
    ? await webkit.launch()
    : await chromium.launch(
        process.platform === "win32" ? { channel: "msedge" } : {},
      );
  try {
    const page = await browser.newPage({
      viewport: { width: 1656, height: 800 },
      timezoneId: "Asia/Shanghai",
      locale: "zh-CN",
    });
    page.setDefaultTimeout(15000);
    await page.route("**/*", (route) => {
      const { pathname } = new URL(route.request().url());
      const file = path.resolve(
        root,
        "." + (pathname === "/" ? "/index.html" : pathname),
      );
      return file.startsWith(root + path.sep)
        ? route.fulfill({ path: file })
        : route.abort();
    });
    await page.clock.install({ time: new Date("2026-12-22T15:59:50Z") });
    await page.addInitScript(() => {
      localStorage.setItem(
        "preview",
        JSON.stringify({
          version: 1,
          items: [
            {
              id: "existing",
              title: "历史未排期",
              kind: "task",
              list: "inbox",
              date: "",
              rev: "old",
              created: 1,
              updated: 1,
            },
          ],
        }),
      );
    });
    await page.goto("http://127.0.0.1/");
    const nav = (name) =>
      page.locator(".nav").getByText(name, { exact: true }).click();
    const quick = page.locator("#quick"),
      picker = page.locator('.quick [aria-label="安排日期"]');
    const date = (title) =>
      page.evaluate(
        (t) =>
          JSON.parse(localStorage.getItem("preview")).items.find(
            (i) => i.title === t,
          )?.date,
        title,
      );
    const add = async (title) => {
      await quick.fill(title);
      await quick.press("Enter");
      await page.locator(".editor").waitFor();
    };
    await nav("收集箱");
    assert.equal(await picker.inputValue(), "2026-12-22");
    await quick.fill("跨日新建");
    await page.clock.fastForward(16000);
    assert.equal(await quick.inputValue(), "跨日新建");
    await quick.press("Enter");
    const row = page.locator(".task").filter({ hasText: "跨日新建" });
    await row.getByText("今天", { exact: true }).waitFor();
    assert.equal(await date("跨日新建"), "2026-12-23");
    if (shots)
      await page
        .locator("main")
        .screenshot({
          path: path.join(shots, kit ? "date-webkit.png" : "date.png"),
        });
    await picker.fill("2026-12-26");
    await add("指定日期");
    assert.equal(await date("指定日期"), "2026-12-26");
    assert.equal(await picker.inputValue(), "2026-12-23");
    await add("明天 检查进度");
    assert.equal(await date("检查进度"), "2026-12-24");
    await picker.fill("2026-12-29");
    await picker.fill("");
    await add("清空后新建");
    assert.equal(await date("清空后新建"), "2026-12-23");
    assert.equal(await date("历史未排期"), "");
    await nav("今天");
    await row.waitFor();
    assert.equal(
      await page.locator(".task").filter({ hasText: "指定日期" }).count(),
      0,
    );
    console.log(
      "PASS",
      kit ? "WebKit" : "Chromium",
      "inbox date, local midnight, picker, relative dates and existing items",
    );
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
