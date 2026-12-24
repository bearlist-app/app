const { chromium, webkit } = require("playwright");
const assert = require("node:assert/strict"),
  path = require("node:path"),
  fs = require("node:fs");
const root = path.resolve(__dirname, "../frontend/dist-client"),
  origin = "http://127.0.0.1";
const engine = process.env.BEAR_ENGINE === "webkit" ? webkit : chromium;
const shots = process.env.BEAR_SHOTS;
async function main() {
  const browser = await engine.launch(
    engine === chromium && process.platform === "win32"
      ? { channel: "msedge" }
      : {},
  );
  const errors = [];
  async function page(width, height, scale = 1.25) {
    const p = await browser.newPage({
      viewport: { width, height },
      screen: { width: 1440, height: 900 },
      locale: "zh-CN",
      deviceScaleFactor: scale,
    });
    p.setDefaultTimeout(15000);
    p.on("pageerror", (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    await p.route("**/*", (r) => {
      const u = new URL(r.request().url());
      const f = path.resolve(
        root,
        "." + (u.pathname === "/" ? "/index.html" : u.pathname),
      );
      return f.startsWith(root + path.sep) &&
        u.origin === origin &&
        fs.existsSync(f)
        ? r.fulfill({ path: f })
        : r.abort();
    });
    return p;
  }
  try {
    const p = await page(1707, 1044, 1.5);
    // Simulate another PC writing to the same account between syncs.
    const remote = {};
    await p.exposeFunction("widgetCloud", ({seed,changes})=>{
      if (!Object.keys(remote).length)
        for(const k of seed)remote[k]=true;
      Object.assign(remote,changes);
      return JSON.stringify({widgets:remote});
    });
    await p.addInitScript(() => {
      const handlers = {};
      window.runtime = {
        EventsOn: (n, f) => {
          handlers[n] = f;
          return () => delete handlers[n];
        },
      };
      window.emit = (n, ...args) => handlers[n](...args);
      window.go = {
        main: {
          App: {
            VisibleClientHeight: async () => window.clientPixels ?? Math.round(996 * devicePixelRatio),
            ResumeLogin: async () => true,
            Load: async () => JSON.stringify({ version: 1, items: [] }),
            LegacyAvailable: async () => false,
            Cloud: async () => ["https://example.invalid", "小熊"],
            Save: async () => {},
            CheckUpdate: async () => "",
            AISettings: async () => window.savedAI?.slice(0, 3) || ["", "", ""],
            AIModels: async (url, key) => {
              if (window.unavailable) throw Error("暂时不可用");
              if (!key && url !== window.savedAI?.[0])
                throw Error("错误的服务商");
              return ["chat-next", "chat-lite"];
            },
            SetAIModel: async (url, model) => {
              if (url !== window.savedAI[0]) throw Error("错误的服务商");
              window.savedAI[1] = model;
            },
            SetAI: async (...values) => {
              window.savedAI = values;
            },
            Sync: async (raw) => raw,
            ShowWidget: async (k) => {
              window.shown = k;
              (window.running ??= {})[k] = true;
            },
            CloseWidget: async (k) => {
              window.closedKind = k;
              (window.running ??= {})[k] = false;
            },
            UpdateWidget: async (k, data) => {
              window.sent = JSON.parse(data);
            },
            AccountRequest: async (_, op, body) => op==="member/widgets"
              ? window.widgetCloud(JSON.parse(body))
              :
              JSON.stringify(
                op.startsWith("member/")
                  ? {
                      vip: !!window.paid,
                      revision: 1,
                      until: Date.now() + 86400000,
                      now: Date.now(),
                      orders: [],
                      vipOnly: {},
                      prices: {},
                      channels: [],
                      allowed: window.paid ? {assistant:true,team:true,integrations:true,stats:true,timeline:true} : {},
                    }
                  : { legacy: true },
              ),
            CalendarData: async () => "",
            Services: async () => ({}),
          },
        },
      };
    });
    await p.goto(origin);
    const toolbar = p.locator("nav .bottom");
    await toolbar.waitFor();
    async function checkToolbar(limit) {
      for (const name of ["云同步", "立即同步", "外观主题", "设置"]) {
        const button = toolbar.locator('[title="' + name + '"]');
        const box = await button.boundingBox();
        assert.ok(box && box.y >= 0 && box.y + box.height <= limit,
          name + " outside visible area " + limit + ": " + JSON.stringify(box));
        await button.click({trial:true});
      }
    }
    // At 150% Windows can reserve 72 physical pixels below a 1044 CSS-px WebView.
    await p.waitForFunction(() => document.querySelector("nav .bottom").getBoundingClientRect().bottom <= 996, null, {timeout:8000});
    await checkToolbar(996);
    if (shots) await p.screenshot({path:path.join(shots,"sidebar-150.png"),clip:{x:0,y:0,width:1707,height:996}});
    await p.evaluate(() => { window.clientPixels = 0; });
    await p.setViewportSize({width:820,height:560});
    await p.locator("nav .links").evaluate(el => { el.scrollTop = el.scrollHeight; });
    await checkToolbar(560);
    await p.setViewportSize({width:1280,height:800});
    await p.waitForFunction(() => document.querySelector("nav .bottom").getBoundingClientRect().bottom === 800);
    await checkToolbar(800);

    await p.locator('[title="全部功能"]').click();
    assert.equal(await p.getByText("桌面小组件", { exact: true }).count(), 0);
    assert.equal(await p.locator('[title="桌面小组件"]').count(), 0);
    if (shots) await p.screenshot({path:path.join(shots,"vip-modules.png")});
    for (const label of ["共享协作","AI 助手","第三方关联"]) {
      await p.locator("button").filter({hasText:label}).locator(".vipLabel").waitFor();
    }
    await p.locator("button").filter({hasText:"AI 助手"}).filter({has:p.locator(".vipLabel")}).click();
    await p.locator(".membership.featured").waitFor();
    assert.equal(await p.locator(".ai-settings").count(),0);
    await p.evaluate(()=>{window.paid=true;window.dispatchEvent(new Event("focus"))});
    await p.locator(".membership.featured").waitFor({state:"hidden"});
    const settings = p.getByText("模型设置", { exact: true });
    const service = p.getByLabel("服务商");
    const apiKey = p.getByLabel("API Key");
    const save = p.getByText("保存设置", { exact: true });
    await settings.click();
    assert.equal(await service.inputValue(), "https://api.deepseek.com");
    assert.equal(await p.locator(".ai-settings input").count(), 1);
    assert(await save.isDisabled());
    await apiKey.fill("test-only");
    await service.selectOption("https://api.moonshot.cn/v1");
    assert.equal(await apiKey.inputValue(), "");
    await service.selectOption("");
    assert.equal(await p.getByLabel("转写模型").count(),0);
    await apiKey.fill("custom-only");
    await p.getByLabel("服务地址").fill("https://example.invalid");
    assert.equal(await apiKey.inputValue(), "");
    for (const [url, model] of [
      ["https://api.deepseek.com", "deepseek-flash"],
      ["https://open.bigmodel.cn/api/paas/v4", "glm-4.7-flash"],
      ["https://api.moonshot.cn/v1", "kimi-k3.1-pro"],
    ]) {
      await service.selectOption(url);
      await apiKey.fill("  test-only  ");
      await save.click();
      await service.waitFor({ state: "hidden" });
      assert.deepEqual(await p.evaluate(() => window.savedAI), [
        url,
        model,
        "",
        "test-only",
      ]);
      await settings.click();
      assert.equal(await service.inputValue(), url);
      assert.equal(await apiKey.inputValue(), "");
    }
    const model = p.getByLabel("对话模型");
    await model.selectOption("chat-next");
    await save.click();
    await service.waitFor({ state: "hidden" });
    await settings.click();
    assert.equal(await model.inputValue(), "chat-next");
    assert.equal(await p.evaluate(() => window.savedAI[3]), "test-only");
    await p.getByText(/已获取 2 个模型/).waitFor();
    if (shots)
      await p
        .locator(".ai-settings")
        .screenshot({ path: path.join(shots, "ai-providers.png") });
    await p.evaluate(() => (window.unavailable = true));
    await p.getByText("刷新模型").click();
    await p.getByText(/已保留当前模型/).waitFor();
    assert.equal(await model.inputValue(), "chat-next");
    p.once("dialog", async d => {
      assert.match(d.message(), /其他设备也将同步清除/);
      await d.accept();
    });
    await p.getByText("清除配置和密钥").click();
    await service.waitFor({ state: "hidden" });
    assert.deepEqual(await p.evaluate(() => window.savedAI), ["", "", "", ""]);
    for(const [label,expected] of [["语音添加","Qwen/Qwen3-8B"],["录音总结","Qwen/Qwen3-32B"]]){
      await p.getByRole("button",{name:label,exact:true}).click();
      await settings.click();
      const popup=p.getByRole("dialog",{name:label+" · 模型设置"});
      await popup.waitFor();
      assert.equal(await service.inputValue(),"https://api.siliconflow.cn/v1");
      assert.equal(await popup.getByLabel(label === "语音添加" ? "提取模型" : "总结模型").inputValue(),expected);
      assert.equal(await p.getByLabel("转写模型").inputValue(),"FunAudioLLM/SenseVoiceSmall");
      assert.equal(await service.locator("option").count(),2);
      await apiKey.fill("test-only");
      if(shots) await popup.screenshot({path:path.join(shots,label+".png")});
      await p.keyboard.press("Escape");
      await popup.waitFor({state:"hidden"});
    }
    await p.locator('[title="设置"]').click();
    const dialog = p.locator(".settingsDialog");
    const tab = (name) =>
      p.locator('.prefSidebar [title="' + name + '"]').click();
    async function shot(name, loc = dialog) {
      if (shots)
        await loc.screenshot({ path: path.join(shots, name + ".png"), timeout:30000, animations:"disabled" });
    }
    const sync = p.locator('[aria-label="同步方式"]');
    await p.locator(".syncOK").waitFor();
    await shot("account");
    await sync.selectOption("0");
    assert.equal(await sync.inputValue(), "0");
    for (const name of ["软件更新", "本机数据", "快捷键", "桌面小组件"]) {
      await tab(name);
      assert.equal(await p.locator(".prefBody h2:visible").innerText(), name);
    }
    assert.equal(await dialog.getByRole("switch").count(), 5);
    const task = p.getByRole("switch", { name: "任务小组件" });
    await task.click();
    await p.waitForFunction(() => window.shown === "task");
    await p.evaluate(() =>
      window.emit(
        "widget-action",
        "task",
        JSON.stringify({ kind: "ready", page: "today", prefs: { size: 15 } }),
      ),
    );
    await p.waitForFunction(() => window.sent?.prefs.size === 15);
    assert.equal(await task.getAttribute("aria-checked"), "true");
    await shot("widgets");
    await p.evaluate(() =>
      window.emit(
        "widget-action",
        "task",
        JSON.stringify({ kind: "add", page: "inbox", title: "收集箱任务" }),
      ),
    );
    await p.waitForFunction(() =>
      window.sent.rows.some(
        (row) => row.title === "收集箱任务" && row.date === window.sent.today,
      ),
    );
    p.once("dialog", (d) => d.accept());
    await p.getByText("恢复默认布局").click();
    await p.waitForFunction(() => window.sent.layout > 0);
    await p.getByLabel("任务选项").click();
    await shot("task");
    await p.getByLabel("字号").selectOption("17");
    await p.waitForFunction(() => window.sent.prefs.size === 17);
    await p.evaluate(() =>
      window.emit(
        "widget-action",
        "task",
        JSON.stringify({ kind: "preferences", patch: { locked: true } }),
      ),
    );
    await p
      .locator('[aria-label="锁定位置和大小"][aria-checked=true]')
      .waitFor();
    for (const theme of [
      "sky",
      "plum",
      "forest",
      "graphite",
      "sand",
      "night",
    ]) {
      await p.evaluate(
        (t) => (document.documentElement.dataset.theme = t),
        theme,
      );
      for (const [width, height] of [
        [1280, 800],
        [830, 560],
        [560, 480],
      ]) {
        await p.setViewportSize({ width, height });
        const fit = await dialog.evaluate(
          (e) =>
            [
              e,
              e.querySelector(".prefBody"),
              e.querySelector(".prefOptions"),
            ].every((n) => n.scrollWidth <= n.clientWidth + 1) &&
            e.getBoundingClientRect().width <= innerWidth,
        );
        assert(fit, theme + " " + width);
      }
    }
    await shot("compact");
    await p.setViewportSize({ width: 1280, height: 800 });
    await shot("night");
    await p.getByLabel("返回小组件列表").click();
    await p.evaluate(() => window.emit("tray-widget", "task"));
    await p.waitForFunction(() => window.closedKind === "task");
    await p.locator('[aria-label="任务小组件"][aria-checked=false]').waitFor();
    // A manual-mode change survives shutdown. Trigger a task sync to flush it.
    await p.evaluate(() => window.emit("tray-widget","habit"));
    await p.waitForFunction(()=>window.shown==="habit");
    await p.reload();
    await p.waitForFunction(()=>window.running?.habit);
    assert.equal(await p.evaluate(()=>!!window.running.task),false);
    await p.locator('nav .bottom [title="立即同步"]').click();
    const saved = () => p.waitForFunction(() => {
      const key = Object.keys(localStorage).find(k=>k.startsWith("bear-widgets:"));
      return key && !Object.keys(JSON.parse(localStorage[key]).changes).length;
    });
    await saved();
    assert.deepEqual(remote,{task:false,habit:true});
    // Other PC has switched calendar on. Logout and an unexpected exit
    // must not be mistaken for a user changing a switch.
    remote.calendar=true;
    await p.evaluate(()=>window.dispatchEvent(new Event("bear-synced")));
    await p.waitForFunction(()=>window.running?.calendar);
    await p.evaluate(()=>{
      window.emit("widget-closed","habit",false,false);
      window.emit("widget-closed","calendar",true,false);
    });
    await p.reload();
    await p.waitForFunction(()=>window.running?.habit && window.running.calendar);
    await p.evaluate(()=>window.emit("widget-closed","calendar",false,true));
    await p.reload();
    await p.waitForFunction(()=>window.running?.habit);
    assert.equal(await p.evaluate(()=>!!window.running.calendar),false);
    await p.evaluate(()=>window.dispatchEvent(new Event("bear-synced")));
    await saved();
    assert.deepEqual(remote,{task:false,habit:true,calendar:false});
    const w = await page(280, 530);
    await w.addInitScript(() => {
      Object.defineProperty(navigator, "platform", { value: "Win32" });
      localStorage.setItem(
        "bear-widget-position-task",
        JSON.stringify({ x: 25, y: 20, w: 390, h: 530 }),
      );
      window.runtime = {
        EventsOn: (n, f) => {
          if (n === "widget-data") window.receive = f;
          return () => {};
        },
        WindowSetMinSize: (w, h) => (window.min = [w, h]),
        WindowSetMaxSize() {},
        WindowGetPosition: async () => ({ x: -1, y: -1 }),
        Quit: () => (window.exited = true),
      };
      window.go = {
        main: {
          WidgetBridge: {
            Kind: async () => "task",
            Slot: async () => 0,
            Place: async (x, y, w, h, locked) => {
              window.pos = [x, y];
              window.size = [w, h];
              window.lock = locked;
            },
            Action: async (raw) => {
              const a = JSON.parse(raw);
              if (a.kind === "ready")
                window.receive(
                  JSON.stringify({
                    page: "today",
                    today: "2026-12-22",
                    rows: [
                      { id: "1", title: "信息化项目建设单位集团发文" },
                      { id: "2", title: "整理会议纪要" },
                    ],
                    lists: [],
                    cloud: true,
                    theme: "sky",
                    layout: 0,
                    prefs: a.prefs,
                  }),
                );
              else window.action = a;
            },
          },
        },
      };
    });
    await w.goto(origin);
    await w.waitForFunction(() => window.pos);
    const { pos, size, right } = await w.evaluate(() => ({
      pos: window.pos,
      size: window.size,
      right: Math.round(
        Math.max(0, screen.availWidth - 300) * devicePixelRatio,
      ),
    }));
    assert.deepEqual(size, [280, 530]);
    assert.equal(await w.evaluate(() => window.lock), false);
    assert.deepEqual(pos, [right, 30]);
    assert.equal(await w.locator('[title="关闭"]').count(), 0);
    await shot("desktop", w.locator(".widget"));
    await w.evaluate(() => {
      window.pos = [7, 42];
      window.receive(
        JSON.stringify({
          page: "today",
          today: "2026-12-22",
          rows: [],
          lists: [],
          layout: 1,
          prefs: { locked: true },
        }),
      );
    });
    await w.waitForFunction(() => window.lock);
    assert.deepEqual(await w.evaluate(() => window.pos), [right, 30]);
    await w.locator(".widgetMore").click();
    await shot("menu", w.locator(".widget"));
    await w.getByText("关闭", { exact: true }).click();
    await w.waitForFunction(() => window.exited);
    assert.deepEqual(errors, []);
    console.log(engine.name(), "desktop settings and widgets passed");
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
