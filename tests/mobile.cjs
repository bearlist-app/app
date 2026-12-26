const cloudExe = process.env.BEAR_CLOUD;
if (!cloudExe) throw new Error("请将 BEAR_CLOUD 设为测试用 Cloud 程序路径");
const { chromium, webkit } = require("playwright"),
  assert = require("node:assert/strict"),
  path = require("node:path"),
  fs = require("node:fs"),
  os = require("node:os");
const { spawn } = require("node:child_process");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bear-mobile-"));
const kit = process.env.BEAR_ENGINE === "webkit";
const base = "http://127.0.0.1:" + (kit ? 19207 : 19208);
const pass = "local-test-bearlist-123";
const child = spawn(path.resolve(cloudExe), [], {
  windowsHide: true,
  cwd: dir,
  env: {
    ...process.env,
    BEAR_DATA: path.join(dir, "cloud-data"),
    BEAR_DOMAIN: "",
    BEAR_USER: "test",
    BEAR_PASSWORD: pass,
    BEAR_ADDR: base.split("//")[1],
    BEAR_USERS: JSON.stringify({ second: pass }),
  },
  stdio: "inherit",
});
const shots = process.env.BEAR_SHOTS || dir;
const auth = {
  Authorization: "Basic " + Buffer.from("test:" + pass).toString("base64"),
};
(async () => {
  const browser = await (kit
    ? webkit.launch({ executablePath: process.env.BEAR_WEBKIT })
    : chromium.launch(
        process.platform === "win32" ? { channel: "msedge" } : {},
      ));
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const p = await context.newPage();
  const issues = [];
  p.setDefaultTimeout(25000);
  p.setDefaultNavigationTimeout(45000);
  p.on("console", (m) => {
    if (
      m.type() === "error" &&
      /Refused|Content Security Policy/i.test(m.text())
    )
      issues.push(m.text().slice(0, 100));
  });
  p.on("pageerror", (e) => issues.push(e.message));
  const tap = async (name) =>
    p.getByRole("button", { name, exact: true }).tap();
  const tab = async (name) =>
    p.locator(".phoneTabs").getByText(name, { exact: true }).tap();
  const shot = async (name) =>
    p.screenshot({
      path: path.join(shots, "phone-" + (kit ? "webkit-" : "") + name + ".png"),
    });
  try {
    const { counts } = require("./sync-traffic.cjs")(p, base);
    if (!kit) await p.clock.install();
    await p.goto(base, { waitUntil: "domcontentloaded" });
    assert.equal(p.url(), base + "/app");
    assert.equal((await fetch(base + "/bearlist.json")).status, 401);
    const manifest = await (await fetch(base + "/manifest.webmanifest")).json();
    for (const icon of manifest.icons)
      assert.equal((await fetch(base + icon.src)).status, 200);
    const signIn = async (user = "test", password = pass) => {
      await p.locator("[name=username]").fill(user);
      await p.locator("[name=password]").fill(password);
      await p.locator(".enter").tap();
    };
    await p.locator(".loginPage").waitFor();
    assert.equal(await p.locator(".task,#quick").count(), 0);
    await p.locator(".loginBrand img").evaluate((img) => img.decode());
    await p.waitForSelector('html[data-font-checked="true"]');
    await shot("login");
    await signIn("test", "wrong");
    await p.getByText(/账号或密码错误/).waitFor();
    await signIn();
    await p.locator("#quick").waitFor();
    // Check the empty state before adding tasks. A content-sized app used to
    // leave the tabs halfway up tall screens on WebViews without dynamic units.
    const resize = async (width, height) => {
      await p.setViewportSize({width, height});
      await p.waitForFunction(([w,h]) => innerWidth === w && innerHeight === h,
        [width,height], {polling: 50, timeout: 3000});
    };
    for (const [width,height,top,bottom,side] of [
      [320,568,0,0,0], [360,800,0,0,0], [390,844,47,34,0],
      [430,932,59,34,0], [600,900,0,0,0], [740,360,0,21,44],
      [760,375,0,0,0], [761,375,0,0,0], [844,390,0,21,47],
      [1024,768,24,20,0], [1180,820,24,20,0], [360,440,0,0,0],
      [360,800,0,0,0],
    ]) {
      await resize(width,height);
      const layout = await p.evaluate(([top,bottom,side]) => {
        const css = document.documentElement.style;
        for (const [edge,n] of Object.entries({top,bottom,left:side,right:side}))
          css.setProperty("--safe-" + edge, n + "px");
        const box = selector => document.querySelector(selector).getBoundingClientRect();
        const tabs = box(".phoneTabs"), nav = box("nav"), main = box("main");
        return {
          app: Math.round(box(".app").height),
          bottom: Math.round(tabs.height ? tabs.bottom : main.bottom),
          top: Math.round(main.top),
          nav: nav.width > 0, tabs: tabs.height > 0,
          fits: main.left >= side && main.right <= innerWidth - side + 1 &&
            box("#quick").width > 0 && document.documentElement.scrollWidth <= innerWidth + 1,
        };
      }, [top,bottom,side]);
      assert.deepEqual(layout, {app:height,bottom:height-bottom,top,
        nav:width>760,tabs:width<=760,fits:true}, JSON.stringify({width,height,layout}));
      if (width === 360 && height === 800) await shot("tall");
      if (width === 844) await shot("landscape");
    }
    await p.evaluate(() => {
      for (const edge of ["top","right","bottom","left"])
        document.documentElement.style.removeProperty("--safe-"+edge);
    });
    // iOS-style visual viewport change without a layout viewport resize.
    await p.locator("#quick").focus();
    await p.evaluate(() => {
      Object.defineProperty(visualViewport,"height",{configurable:true,value:420});
      visualViewport.dispatchEvent(new Event("resize"));
    });
    assert.equal(await p.locator(".phoneTabs").evaluate(el=>Math.round(el.getBoundingClientRect().bottom)),420);
    await p.evaluate(() => {
      delete visualViewport.height;
      visualViewport.dispatchEvent(new Event("resize"));
      document.activeElement.blur();
    });
    assert.equal(await p.locator(".phoneTabs").evaluate(el=>Math.round(el.getBoundingClientRect().bottom)),800);
    await resize(390,844);
    const settings = async () => {
      await tab("更多");
      await tap("设置与同步");
    };
    await settings();
    await p.getByText(/上次同步/).waitFor();
    for (const [width,height] of [[320,568],[740,360],[844,390],[1024,768],[390,844]]) {
      await resize(width,height);
      const sheet = await p.locator(".phoneSettings").boundingBox();
      assert.ok(sheet.x >= -1 && sheet.y >= -1 && sheet.width + sheet.x <= width + 1 &&
        sheet.height + sheet.y <= height + 1);
      assert.ok(await p.locator(".phonePrefContent").evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    }
    await p.getByLabel("同步方式").selectOption("0");
    await p.locator('.dialog [title="关闭"]').tap();
    const create = async (title) => {
      await p.locator("#quick").fill(title);
      await p.locator('[title="保存任务"]').tap();
      await p.getByLabel("备注", { exact: true }).fill("已保存的备注");
      assert.equal(await p.locator(".phoneTabs").isVisible(),false);
      await resize(844,390);
      assert.ok(await p.locator(".editor").isVisible());
      assert.ok(await p.locator("main").isVisible());
      await resize(390,844);
      await p.locator('[title="关闭详情"]').tap();
    };
    await tab("收集箱");
    await create("手机上的第一项任务");
    const firstTask = p.locator(".task").filter({ hasText: "手机上的第一项任务" });
    await firstTask.getByText("今天", { exact: true }).waitFor();
    await tab("今天");
    await firstTask.waitFor();
    await p.locator(".rowPriority select").first().selectOption("3");
    await create("整理本周阅读笔记");
    await p.locator(".task .tick").first().tap();
    await shot("today");
    await tab("日历");
    await p.locator("h1").getByText("日历").waitFor();
    await shot("calendar");
    await tab("习惯");
    await tap("新建习惯");
    await p.getByPlaceholder("习惯名称").fill("散步");
    await tap("保存习惯");
    await p.locator(".habitdays button").last().tap();
    await tab("今天");
    for (const w of [320, 360, 390, 430]) {
      await p.setViewportSize({ width: w, height: 740 });
      const row = p.locator(".task").filter({ hasText: "手机上的第一项任务" });
      const remark = row.locator(".taskRemark");
      assert.equal(await remark.textContent(), "已保存的备注");
      const titleBox = await row.locator(".taskTitle").boundingBox();
      const noteBox = await remark.boundingBox();
      assert.equal(noteBox.x, titleBox.x);
      assert.ok(noteBox.y >= titleBox.y + titleBox.height);
      assert.ok(
        await p.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            document.querySelector(".phoneTabs").getBoundingClientRect()
              .bottom <=
              innerHeight + 1,
        ),
      );
    }
    await settings();
    await shot("settings");
    const count = { ...counts };
    if (!kit) await p.clock.fastForward(65000);
    await p.waitForTimeout(2400);
    assert.deepEqual(counts, count);
    const unsynced = await fetch(base + "/bearlist.json", { headers: auth });
    if (unsynced.ok) assert.ok(!(await unsynced.text()).includes("散步"));
    await tap("立即同步");
    await p.getByText(/上次同步/).waitFor();
    await p.getByLabel("同步方式").selectOption("1");
    let res = await fetch(base + "/bearlist.json", { headers: auth });
    const data = await res.json();
    const row = data.items.find((r) => r.title === "手机上的第一项任务");
    assert.equal(row.priority, 3);
    assert.equal(row.note, "已保存的备注");
    assert.ok(data.items.find((r) => r.title === "整理本周阅读笔记").done);
    assert.ok(data.items.find((r) => r.title === "散步").days.length);
    row.title = "电脑修改的任务";
    row.updated += 3000;
    assert.equal(
      (
        await fetch(base + "/bearlist.json", {
          method: "PUT",
          headers: { ...auth, "If-Match": res.headers.get("etag") },
          body: JSON.stringify(data),
        })
      ).status,
      204,
    );
    if (kit) await tap("立即同步");
    else {
      const before = counts.delta;
      await p.clock.fastForward(67000);
      await p.locator(".task").getByText(row.title).waitFor();
      assert.ok(counts.delta > before);
      console.log("PASS manual suppression and 1-minute incremental sync");
    }
    await p.locator(".task").getByText(row.title).waitFor();
    await p.locator('.dialog [title="关闭"]').tap();
    if (!kit) {
      await p.waitForFunction(() => navigator.serviceWorker.controller);
      await context.setOffline(true);
      await create("离线记录");
      await p.reload({ waitUntil: "domcontentloaded" });
      await signIn();
      await p.getByText("离线记录").waitFor();
      assert.ok(
        await p.evaluate(async () => !(await caches.match("/bearlist.json"))),
      );
      await context.setOffline(false);
    } else {
      await p.reload();
      await signIn();
    }
    await p.getByText(row.title).waitFor();
    assert.ok(
      await p.evaluate(
        () => !JSON.stringify(localStorage).includes("local-test-bearlist"),
      ),
    );
    await settings();
    assert.equal(await p.getByLabel("同步方式").inputValue(), "1");
    await p.getByRole("button", { name: "退出登录" }).waitFor();
    await tap("退出登录");
    await p.locator(".loginPage").waitFor();
    await signIn("second");
    await p.locator("#quick").waitFor();
    assert.equal(await p.locator(".task").count(), 0);
    assert.deepEqual(issues, []);
    console.log(
      "PASS",
      kit ? "WebKit" : "Chromium offline",
      "touch, add, edit, flags, complete, calendar, habit, login, two-way sync, reload",
    );
  } catch (e) {
    await shot("error").catch(() => {});
    console.error(
      issues,
      await p
        .locator("body")
        .innerText()
        .catch(() => ""),
    );
    throw e;
  } finally {
    await browser.close();
  }
})()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => child.kill());
