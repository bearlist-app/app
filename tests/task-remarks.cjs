// 先执行 npm --prefix frontend run build:client。用隔离的本地预览数据检查任务行。
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium, webkit } = require("playwright");

const root = path.resolve(__dirname, "../frontend/dist-client");
const kit = process.env.BEAR_ENGINE === "webkit";
const shots = process.env.BEAR_SHOTS;
const longNote =
  "汇总各部门反馈，明确每项任务的责任人和完成时间，\n审批通过后逐项下达，并在周五前收齐回执。";

(async () => {
  const browser = kit
    ? await webkit.launch()
    : await chromium.launch(
        process.platform === "win32" ? { channel: "msedge" } : {},
      );
  try {
    const page = await browser.newPage({
      viewport: { width: 1656, height: 800 },
      deviceScaleFactor: 1.5,
      locale: "zh-CN",
    });
    page.setDefaultTimeout(6000);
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
    await page.addInitScript((note) => {
      const d = new Date();
      const date = [d.getFullYear(), d.getMonth() + 1, d.getDate()]
        .map((v) => String(v).padStart(2, "0"))
        .join("-");
      const items = [
        {
          title: "集团发文",
          note: "核对发文字号和附件，下午 3 点前提交办公室。",
        },
        { title: "遗留任务批复下达", note },
        { title: "例会", note: "  \n " },
        { title: "季度计划".repeat(24), note, tag: "计划" },
      ].map((item, i) => ({
        ...item,
        id: "demo" + i,
        kind: "task",
        date,
        created: Date.now() - i,
        updated: Date.now() - i,
        rev: "sample" + i,
      }));
      localStorage.setItem("preview", JSON.stringify({ version: 1, items }));
    }, longNote);
    await page.goto("http://127.0.0.1/");
    const task = (title) => page.locator(".task").filter({ hasText: title });
    const first = task("集团发文"),
      second = task("遗留任务"),
      empty = task("例会");
    const box = (row, selector) => row.locator(selector).boundingBox();
    await first.click();
    await page.locator(".editor").waitFor();
    await page.evaluate(() => document.fonts.ready.then(() => true));
    assert.equal(await empty.locator(".taskRemark").count(), 0);
    assert.equal(
      await second.locator(".taskRemark").getAttribute("title"),
      longNote,
    );
    assert.equal(
      await first.boundingBox().then((b) => b.height),
      (await empty.boundingBox()).height,
    );
    assert.equal(
      (await box(first, ".rowPriority")).x,
      (await box(empty, ".rowPriority")).x,
    );
    for (const row of [first, second, task("季度计划")]) {
      const title = await box(row, ".taskTitle"),
        note = await box(row, ".taskRemark");
      assert.ok(
        note.x > title.x + title.width && note.y < title.y + title.height,
      );
      assert.ok(note.x + note.width <= (await box(row, ".rowPriority")).x);
    }
    assert.equal(
      (await box(first, ".taskRemark")).x,
      (await box(second, ".taskRemark")).x,
    );
    assert.ok(
      await second
        .locator(".taskRemark")
        .evaluate(
          (el) =>
            el.scrollWidth > el.clientWidth &&
            getComputedStyle(el).textOverflow === "ellipsis",
        ),
    );
    if (shots) {
      const area = await page.locator("main").boundingBox();
      await page.screenshot({
        path: path.join(shots, kit ? "webkit.png" : "desktop.png"),
        clip: { x: area.x + 12, y: 6, width: area.width - 24, height: 346 },
      });
    }
    for (const theme of ["forest", "plum", "sand", "graphite", "night"]) {
      await page.evaluate((name) => {
        document.documentElement.dataset.theme = name;
      }, theme);
      const note = await box(first, ".taskRemark");
      assert.ok(note.x > (await box(first, ".taskTitle")).x);
      assert.ok(note.x + note.width <= (await box(first, ".rowPriority")).x);
      if (shots && theme === "night")
        await page
          .locator("main")
          .screenshot({ path: path.join(shots, "night.png") });
    }
    await page.evaluate(() => {
      delete document.documentElement.dataset.theme;
    });
    await page.setViewportSize({ width: 900, height: 768 });
    if (shots)
      await page
        .locator("main")
        .screenshot({ path: path.join(shots, "narrow.png") });
    const title = await box(first, ".taskTitle"),
      note = await box(first, ".taskRemark");
    assert.ok(
      note.x === title.x && note.y >= title.y + title.height,
      JSON.stringify({ title, note }),
    );
    const editor = page.getByLabel("备注", { exact: true });
    await editor.fill("修改后\n第二行");
    assert.equal(
      await first.locator(".taskRemark").textContent(),
      "修改后　第二行",
    );
    await editor.fill("");
    await first.locator(".taskRemark").waitFor({ state: "detached" });
    console.log("PASS", kit ? "WebKit" : "Chromium", "task remarks");
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
