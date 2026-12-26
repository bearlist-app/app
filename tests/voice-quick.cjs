const { chromium, webkit } = require("playwright");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  { spawn } = require("node:child_process");
const root = path.resolve(__dirname, "../frontend/dist-client");
const phone = !!process.env.BEAR_CLOUD,
  kit = process.env.BEAR_ENGINE === "webkit";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bear-voice-"));
const base = "http://127.0.0.1:" + (kit ? 19311 : 19312);
const model = "https://api.siliconflow.cn/v1";
const prompt =
  "明天上午九点整理项目资料，下午三点和研发确认排期，这个最重要。再买一袋咖啡豆。";
const next = new Date();
next.setDate(next.getDate() + 1);
const tomorrow = [
  next.getFullYear(),
  String(next.getMonth() + 1).padStart(2, "0"),
  String(next.getDate()).padStart(2, "0"),
].join("-");
const reply = JSON.stringify({
  tasks: [
    { title: "整理项目资料", date: tomorrow, time: "09:00" },
    { title: "和研发确认排期", date: tomorrow, time: "15:00", priority: 3 },
    { title: "买一袋咖啡豆", priority: 8, date: "2025-02-30", time: "29:88" },
    null,
    { title: " " },
  ],
});
const pass = "voice-test-only-123";
const child =
  phone &&
  spawn(path.resolve(process.env.BEAR_CLOUD), [], {
    cwd: dir,
    windowsHide: true,
    env: {
      ...process.env,
      BEAR_ADDR: base.split("//")[1],
      BEAR_USER: "test",
      BEAR_PASSWORD: pass,
      BEAR_DATA: path.join(dir, "data"),
      BEAR_DOMAIN: "",
    },
  });
async function test() {
  const browser = await (kit
    ? webkit.launch({ executablePath: process.env.BEAR_WEBKIT })
    : chromium.launch(
        process.platform === "win32" ? { channel: "msedge" } : {},
      ));
  const p = await browser.newPage({
    viewport: phone
      ? { width: 390, height: 844 }
      : { width: 1280, height: 820 },
    ...(phone ? { userAgent: "Android BearListAndroid/2.2.12" } : {}),
    hasTouch: phone,
    isMobile: phone,
    locale: "zh-CN",
    timezoneId: Intl.DateTimeFormat().resolvedOptions().timeZone,
    serviceWorkers: "block",
    deviceScaleFactor: 1.25,
  });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (e) => {
    if (
      e.type() === "error" &&
      /Content Security Policy|Refused/i.test(e.text())
    )
      errors.push(e.text());
  });
  const shots = process.env.BEAR_SHOTS;
  const shot = async (name) => {
    if (shots)
      await p.screenshot({
        path: path.join(
          shots,
          (phone ? "mobile-" : "pc-") + (kit ? "webkit-" : "") + name + ".png",
        ),
      });
  };
  const btn = (name) => p.getByRole("button", { name, exact: true });
  const tap = async (locator) => (phone ? locator.tap() : locator.click());
  const hit = (name) => tap(btn(name));
  const panel = p.locator(".vq-panel"),
    quick = p.locator("#quick");
  const fits = async () =>
    assert.deepEqual(
      await p.evaluate(() =>
        [
          ...document.querySelectorAll(
            "body,.quick,.vq-panel,.vq-actions,.vq-row,.ai-settings,.ai-dialog",
          ),
        ]
          .filter((el) => el.scrollWidth > el.clientWidth + 2)
          .map((el) => [el.className, el.clientWidth, el.scrollWidth]),
      ),
      [],
    );
  p.setDefaultTimeout(kit ? 25000 : 9000);
  let count = 0;
  try {
    await p.route(phone ? model + "/**" : "**/*", async (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (req.url().startsWith(model + "/")) {
        if (req.method() === "OPTIONS")
          return route.fulfill({
            status: 204,
            headers: {
              "access-control-allow-origin": base,
              "access-control-allow-headers": "authorization,content-type",
              "access-control-allow-methods": "POST,GET",
            },
          });
        assert.equal(req.headers().authorization, "Bearer test-secret");
        if (url.pathname.endsWith("/audio/transcriptions")) {
          count++;
          assert.match(req.headers()["content-type"], /multipart/);
          assert(req.postDataBuffer().length > 200);
          if (process.env.BEAR_WAV)
            assert(req.postDataBuffer().includes(Buffer.from("WAVEfmt ")));
          return route.fulfill({
            json: { text: prompt },
            headers: { "access-control-allow-origin": base },
          });
        }
        assert.equal(JSON.parse(req.postData()).messages[1].content, prompt);
        return route.fulfill({
          json: { choices: [{ message: { content: reply } }] },
          headers: { "access-control-allow-origin": base },
        });
      }
      if (url.origin !== base) return route.abort();
      if (phone) return route.continue();
      const f = path.resolve(
        root,
        "." + (url.pathname === "/" ? "/index.html" : url.pathname),
      );
      return f.startsWith(root + path.sep) && fs.existsSync(f)
        ? route.fulfill({ path: f })
        : route.abort();
    });
    await p.addInitScript(
      ({ phone, model, prompt, reply }) => {
        window.transfers = 0;
        // Generate a synthetic microphone. No actual microphone is accessed.
        Object.defineProperty(navigator, "mediaDevices", {
          value: {
            getUserMedia: async () => {
              if (window.deny)
                throw new DOMException("denied", "NotAllowedError");
              const ctx = (window.ctx ??= new AudioContext());
              await ctx.resume();
              const sink = ctx.createMediaStreamDestination(),
                osc = ctx.createOscillator();
              osc.connect(sink);
              osc.start();
              osc.stop(ctx.currentTime + 2);
              window.track = sink.stream.getAudioTracks()[0];
              return sink.stream;
            },
          },
        });
        if (!phone) {
          window.runtime = { EventsOn: () => () => {} };
          window.config = [model, "chat", "audio"];
          window.go = {
            main: {
              App: {
                ResumeLogin: async () => true,
                Cloud: async () => ["https://example.invalid", "test"],
                Save: async (raw) => (window.items = JSON.parse(raw).items),
                Load: async () => JSON.stringify({ version: 1, items: [] }),
                LegacyAvailable: async () => false,
                Sync: async (raw) => raw,
                CheckUpdate: async () => "",
                CalendarData: async () => "",
                Services: async () => ({}),
                AccountRequest: async () =>
                  JSON.stringify({ legacy: true, vip: true, orders: [], allowed: { assistant:true }, vipOnly: {} }),
                AISettings: async () => window.config,
                AIModels: async () => ["Qwen/Qwen3-8B","FunAudioLLM/SenseVoiceSmall"],
                TranscribeAI: async (base, ext, data) => {
                  window.transfers++;
                  if (base !== model || !data.length) throw Error();
                  if (window.silent) return "";
                  return prompt;
                },
                AskAI: async (base, mode, text) => {
                  if (base !== model || mode !== "tasks" || text !== prompt)
                    throw Error();
                  return window.bad ? "{}" : reply;
                },
              },
            },
          };
        }
      },
      { phone, model, prompt, reply },
    );
    if (phone) {
      for (let n = 0; n < 40; n++) {
        if (
          await fetch(base + "/healthz")
            .then((r) => r.ok)
            .catch(() => false)
        )
          break;
        await new Promise((r) => setTimeout(r, 150));
      }
      // Exercise the mobile voice flow with an entitled test account.
      await p.route(/\/member\/(status|access)$/, route => route.fulfill({
        json: {vip:true, until:Date.now()+86400000*365, orders:[], prices:{}, channels:[], vipOnly:{assistant:true}, allowed:{assistant:true}, revision:1},
      }));
      const vaultRequests = [];
      p.on("request", r => {
        if (r.url() === base + "/member/ai-config")
          vaultRequests.push(r.postDataJSON());
      });
      await p.goto(base + "/app");
      await p.locator("[name=username]").fill("test");
      await p.locator("[name=password]").fill(pass);
      await tap(p.locator(".enter"));
      await quick.waitFor();
      assert.equal(await p.locator(".vq-mic").count(), 0);
      await tap(p.locator(".phoneTabs").getByText("更多"));
      await hit("设置与同步");
      await p.getByText("Android · 2.2.12").waitFor();
      await fits();
      await p.getByText("续费会员").waitFor();
      for (const [width,height] of [[320,568],[360,780],[430,932],[740,360],[390,844]]) {
        await p.setViewportSize({width,height});
        assert.ok(await p.locator(".phonePrefContent").evaluate(el=>el.scrollWidth <= el.clientWidth+1));
        assert.ok(await p.locator(".phonePrefBar").evaluate(el=>el.getBoundingClientRect().top>=0));
      }
      await shot("version");
      await tap(p.getByRole("button",{name:"刷新会员状态"}));
      await hit("续费会员");
      await p.evaluate(() => document.documentElement.dataset.theme = "plum");
      await p.setViewportSize({width: 346, height: 755});
      const collapse = p.locator('.membership .upgrade[aria-expanded="true"] span');
      assert.equal(await collapse.innerText(), "收起");
      assert.ok(await collapse.evaluate(el => {
        const button = el.parentElement, style = getComputedStyle(el);
        return el.getBoundingClientRect().width >= 24 &&
          style.webkitTextFillColor !== getComputedStyle(button).backgroundColor &&
          button.scrollWidth <= button.clientWidth + 1 &&
          button.getBoundingClientRect().right <= innerWidth;
      }));
      await p.waitForTimeout(350);
      await shot("vip-expanded");
      await hit("收起");
      await p.setViewportSize({width: 390, height: 844});
      await tap(p.locator('.phonePrefBar [title="关闭"]'));
      await tap(p.locator(".phoneTabs").getByText("更多"));
      await hit("AI 助手");
      await hit("语音添加");
      await hit("模型设置");
      const popup = p.getByRole("dialog", {name:"语音添加 · 模型设置"});
      assert.equal(await popup.getByRole("combobox",{name:"服务商"}).inputValue(),model);
      assert.equal(await popup.getByRole("combobox",{name:"提取模型"}).inputValue(),"Qwen/Qwen3-8B");
      assert.equal(await popup.getByRole("combobox",{name:"转写模型"}).inputValue(),"FunAudioLLM/SenseVoiceSmall");
      await shot("models");
      await popup.getByLabel("API Key", { exact: true }).fill("test-secret");
      await fits();
      await hit("保存设置");
      await p.locator(".ai-settings").waitFor({ state: "hidden" });
      const writes = vaultRequests.filter(q => q.action === "write");
      assert.equal(writes.length, 1);
      assert.equal(writes[0].scene, "tasks");
      assert.ok(writes[0].ciphertext.length > 40);
      assert.ok(!JSON.stringify(vaultRequests).includes("test-secret"));
      assert.ok(!JSON.stringify(vaultRequests).includes(model));
      if (!kit) {
        await p.evaluate(() => window.deny = true);
        await hit("开始录音");
        await p.getByText(/系统设置.*权限中允许麦克风/).waitFor();
        await p.evaluate(() => {
          window.deny = false;
          window.originalRecorder = window.MediaRecorder;
          // Simulate a recorder that stops before its first audio chunk.
          window.MediaRecorder = class {
            static isTypeSupported() { return true; }
            constructor(stream) { this.stream = stream; }
            start() { this.state = "recording"; }
            stop() { this.state = "inactive"; this.onstop(); }
          };
        });
        await hit("开始录音");
        await tap(p.getByRole("button", {name: /停止录音/}));
        await p.getByText("未采集到音频，请重新录音。").waitFor();
        await p.evaluate(() => {
          window.MediaRecorder = class {
            static isTypeSupported() { return true; }
            start() { throw new DOMException("codec", "NotSupportedError"); }
          };
        });
        await hit("开始录音");
        const stop = p.getByRole("button", {name: /停止录音/});
        await stop.waitFor();
        await p.waitForTimeout(1500);
        await tap(stop);
        await p.locator("audio").waitFor();
        assert.equal(await p.evaluate(() => window.track.readyState), "ended");
        await tap(p.locator('button[title="移除录音"]'));
        await p.evaluate(() => window.MediaRecorder = window.originalRecorder);
      }
      // A second installation has only the account login, no previous browser data.
      const device = await browser.newPage({viewport:{width:390,height:844},serviceWorkers:"block"});
      await device.route(/\/member\/(status|access)$/, route => route.fulfill({
        json: {vip:true, orders:[], vipOnly:{assistant:true}, allowed:{assistant:true}, revision:1},
      }));
      let authorized = false;
      await device.route(model + "/**", route => {
        if (route.request().method() === "OPTIONS") return route.fulfill({
          status:204, headers:{"access-control-allow-origin":base,"access-control-allow-headers":"authorization","access-control-allow-methods":"GET"},
        });
        authorized = route.request().headers().authorization === "Bearer test-secret";
        return route.fulfill({json:{data:[{id:"Qwen/Qwen3-8B"},{id:"FunAudioLLM/SenseVoiceSmall"}]},headers:{"access-control-allow-origin":base}});
      });
      await device.goto(base + "/app");
      await device.locator("[name=username]").fill("test");
      await device.locator("[name=password]").fill(pass);
      await device.locator(".enter").click();
      await device.locator(".vq-mic").waitFor({timeout:kit ? 25000 : 10000});
      assert.ok(await device.evaluate(() => !JSON.stringify([localStorage, sessionStorage]).includes("test-secret")));
      await device.locator(".phoneTabs").getByText("更多").click();
      await device.getByRole("button",{name:"AI 助手",exact:true}).click();
      await device.getByRole("button",{name:"语音添加",exact:true}).click();
      await device.getByRole("button",{name:"模型设置",exact:true}).click();
      await device.getByText(/API Key 已从云端同步/).waitFor();
      if(shots) await device.screenshot({path:path.join(shots,"mobile-synced-key.png")});
      const input = device.locator(".ai-settings input[type=password]");
      assert.equal(await input.inputValue(),"");
      assert.ok(!(await device.content()).includes("test-secret"));
      await device.locator(".ai-settings").getByText(/已获取|已保留当前模型/).waitFor();
      assert.ok(authorized);
      await input.fill("unsaved-example");
      await device.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
      assert.equal(await input.inputValue(),"unsaved-example");
      await device.close();
      console.log("Encrypted profile restored on a fresh device");
      await tap(p.locator(".phoneTabs").getByText("收集箱"));
    } else {
      await p.goto(base);
      await tap(p.locator("nav .nav").filter({ hasText: "收集箱" }));
    }
    await p.locator(".vq-mic").waitFor();
    await p.evaluate(() => document.fonts.ready);
    await shot("entry");
    const audioAvailable = await p.evaluate(() => !!window.AudioContext);
    if (kit && !audioAvailable) {
      await hit("语音输入");
      await panel.getByText(/不支持录音/).waitFor();
      await hit("改用文字");
      await panel.locator("textarea").fill(prompt);
      console.log("WebKit without Web Audio: unsupported capture -> text");
    } else {
      if (process.env.BEAR_WAV)
        await p.evaluate(() =>
          Object.defineProperty(window, "MediaRecorder", { value: undefined }),
        );
      await hit("语音输入");
      await p.locator(".vq-live").waitFor();
      await hit("暂停");
      await panel.getByText("已暂停", { exact: false }).waitFor();
      await hit("继续");
      await hit("取消");
      assert.equal(await p.evaluate(() => window.track.readyState), "ended");
      assert.equal(count + (await p.evaluate(() => window.transfers)), 0);
      await p.evaluate(() => (window.deny = true));
      await hit("语音输入");
      await panel.getByRole("alert").waitFor();
      await hit("改用文字");
      await tap(panel.locator('[aria-label="关闭"]'));
      await p.evaluate(() => (window.deny = false));
      await hit("语音输入");
      await p.locator(".vq-live").waitFor();
      await p.waitForTimeout(1150);
      await fits();
      await shot("voice");
      await hit("结束并转写");
      await panel.locator("textarea").waitFor();
      assert.equal(await panel.locator("textarea").inputValue(), prompt);
      assert.equal(count + (await p.evaluate(() => window.transfers)), 1);
      await fits();
      await shot("transcript");
    }
    if (!phone) {
      await p.evaluate(() => (window.bad = true));
      await hit("AI 提单");
      await panel.getByRole("alert").waitFor();
      await hit("返回原文");
      await p.evaluate(() => (window.bad = false));
    }
    await hit("AI 提单");
    const rows = p.locator(".vq-row");
    await rows.first().waitFor();
    assert.equal(await rows.count(), 3);
    assert.equal(await rows.nth(1).locator("select").inputValue(), "3");
    assert.equal(await rows.last().locator("select").inputValue(), "0");
    assert.equal(await rows.last().locator(".vq-auto").count(), 1);
    assert.equal(await p.locator(".task").count(), 0);
    await fits();
    await shot("review");
    if (phone) {
      for (let width of [320, 375, 430, 768]) {
        await p.setViewportSize({ width, height: width === 320 ? 568 : 844 });
        await fits();
      }
      await p.setViewportSize({ width: 390, height: 844 });
    }
    await hit("取消全选");
    assert(await btn("添加 0 条任务").isDisabled());
    await hit("全选");
    await tap(rows.first().locator("[type=checkbox]"));
    await rows.last().locator(".vq-title").fill("买两袋咖啡豆");
    await rows.last().locator("select").selectOption("2");
    await rows.last().locator("[type=date]").fill("2030-06-13");
    await tap(rows.last().locator(".timeTrigger"));
    await tap(p.locator(".timePanel .presets").getByText("18:00"));
    await hit("添加 2 条任务");
    await p.locator(".vq-toast").waitFor();
    assert.equal(await p.locator(".task").count(), 2);
    await shot("added");
    if (!phone)
      assert.deepEqual(
        await p.evaluate(() =>
          window.items.map((t) => [t.title, t.date, t.time, t.priority]),
        ),
        [
          ["和研发确认排期", tomorrow, "15:00", 3],
          ["买两袋咖啡豆", "2030-06-13", "18:00", 2],
        ],
      );
    await hit("撤销");
    assert.equal(await p.locator(".task").count(), 0);
    await quick.fill(prompt);
    await hit("AI 提单");
    await panel.locator("textarea").fill("单条任务");
    await hit("添加为一条");
    await p.locator(".task").getByText("单条任务").waitFor();
    assert.equal(
      await p.evaluate(() =>
        JSON.stringify(localStorage).includes("test-secret"),
      ),
      false,
    );
    if (!phone) {
      await p.evaluate(() => {
        window.config[2] = "";
      });
      await tap(p.locator("nav .nav").filter({ hasText: "今天" }));
      await hit("语音输入");
      await panel.getByText(/请在 AI 助手/).waitFor();
      await hit("前往设置");
      await p.locator(".ai-settings").waitFor();
      assert.equal(
        await p.getByRole("dialog").getByRole("combobox", {name: "服务商"}).inputValue(),
        model,
      );
    }
    assert.deepEqual(errors, []);
    console.log(
      "PASS",
      kit ? "WebKit" : "Chromium",
      phone ? "mobile" : "desktop",
      audioAvailable
        ? "record pause cancel denied transcribe"
        : "text fallback",
      "extract review date time flags confirm undo text",
    );
  } catch (e) {
    console.error(
      errors,
      await p
        .locator("body")
        .innerText()
        .catch(() => ""),
    );
    await shot("error").catch(() => {});
    throw e;
  } finally {
    await browser.close();
  }
}
test()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => {
    if (child) child.kill();
  });
