// Real Cloud, real authenticated HTTP and IndexedDB, isolated users.
const { chromium, webkit } = require("playwright");
const { spawn, spawnSync } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const assert = require("node:assert/strict");
const kit = process.env.BEAR_ENGINE === "webkit";
const base = "http://127.0.0.1:" + (kit ? 19519 : 19518);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bear-invite-"));
const password = "isolated-invite-test";
const hash = require("node:crypto")
  .createHash("sha256")
  .update(password)
  .digest("hex");
fs.writeFileSync(
  path.join(dir, "accounts.json"),
  JSON.stringify({
    Primary: "owner",
    Users: { owner: hash, guest: hash, other: hash, desktop: hash },
    VIP: { owner: new Date(Date.now() + 86400000).toISOString() },
  }),
);
const child = spawn(path.resolve(process.env.BEAR_CLOUD), [], {
  cwd: dir,
  windowsHide: true,
  env: {
    ...process.env,
    BEAR_ADDR: base.slice(7),
    BEAR_DATA: dir,
    BEAR_USER: "",
    BEAR_PASSWORD: "",
    BEAR_USERS: "",
    BEAR_DOMAIN: "",
    BEAR_PUBLIC_URL: "",
  },
  stdio: "inherit",
});
async function request(user, q) {
  const r = await fetch(base + "/team.json", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization:
        "Basic " + Buffer.from(user + ":" + password).toString("base64"),
    },
    body: JSON.stringify({ items: [], ...q }),
  });
  if (!r.ok) throw Error(await r.text());
  return r.json();
}
const btn = (p, name) => p.getByRole("button", { name, exact: true }).click();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  let b, desktop;
  try {
    b = await (kit
      ? webkit.launch()
      : chromium.launch(
          process.platform === "win32" ? { channel: "msedge" } : {},
        ));
    const errors = [];
    const shot = async (page, stage) => {
      if (process.env.BEAR_SHOTS)
        await page.screenshot({
          path: path.join(
            process.env.BEAR_SHOTS,
            "invite-" + (kit ? "webkit" : "chromium") + "-" + stage + ".png",
          ),
        });
    };
    const login = async (user, url = base + "/app", phone = false) => {
      const p = await b.newPage(
        phone
          ? {
              viewport: { width: 375, height: 812 },
              hasTouch: true,
              isMobile: true,
            }
          : { viewport: { width: 1320, height: 900 } },
      );
      p.on("pageerror", (e) => errors.push(e.message));
      p.setDefaultTimeout(kit ? 30000 : 10000);
      await p.goto(url);
      await p.locator("[name=username]").fill(user);
      await p.locator("[name=password]").fill(password);
      await p.locator(".enter").click();
      await p.locator(".app").waitFor();
      return p;
    };
    const id = "team:camp";
    await request("owner", {
      action: "create",
      id,
      items: [
        { id, kind: "list", title: "露营", updated: 1, rev: "v1" },
        {
          id: id + ":a",
          list: id,
          kind: "task",
          title: "准备帐篷",
          updated: 2,
          rev: "v2",
        },
      ],
    });
    const owner = await login("owner");
    await owner.locator(".listnav").getByText("露营", { exact: true }).click();
    await btn(owner, "邀请成员");
    await btn(owner, "生成邀请");
    const code = await owner.getByTestId("invite-code").innerText();
    assert.match(code, /^[A-Z2-9]{8}$/);
    const link = base + "/join#" + code;
    const landing = await b.newPage();
    await landing.goto(link);
    await landing.getByText(code, { exact: true }).waitFor({ timeout: 3000 });
    assert(!(await landing.getByText("准备帐篷").count()));
    await btn(owner, "二维码");
    await owner.locator(".invitePanel svg.inviteQR").waitFor();
    const pixels = await owner.locator(".inviteQR").evaluate(async (el) => {
      const img = new Image();
      img.src =
        "data:image/svg+xml;charset=utf-8," +
        encodeURIComponent(new XMLSerializer().serializeToString(el));
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 256;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, 256, 256);
      return Array.from(ctx.getImageData(0, 0, 256, 256).data);
    });
    const decode = require(
      require.resolve("jsqr", { paths: [path.resolve("frontend")] }),
    );
    assert.equal(decode(Uint8ClampedArray.from(pixels), 256, 256)?.data, link);
    const guest = await login("guest", base + "/app#invite=" + code, true);
    await guest.getByRole("button", { name: "确认加入" }).waitFor();
    await shot(guest, "guest");
    assert.equal(await guest.getByText("准备帐篷").count(), 0);
    await btn(guest, "确认加入");
    await guest.getByText("准备帐篷", { exact: true }).first().waitFor();
    const quick = guest.locator("#quick");
    await quick.fill("野餐垫");
    await quick.press("Enter");
    for (let i = 0; i < 25; i++) {
      if (
        (await request("owner", { action: "sync" })).items.some(
          (t) => t.title === "野餐垫",
        )
      )
        break;
      await wait(250);
    }
    assert(
      (await request("owner", { action: "sync" })).items.some(
        (t) => t.title === "野餐垫",
      ),
    );
    assert(
      !(
        await (
          await fetch(base + "/bearlist.json", {
            headers: {
              Authorization:
                "Basic " + Buffer.from("guest:" + password).toString("base64"),
            },
          })
        ).text()
      ).includes("野餐垫"),
    );
    if (process.env.BEAR_NATIVE_INVITE === "1") {
      const build = spawnSync(
        "pwsh",
        ["-NoProfile", "-File", "tests/build-journey.ps1", "-InviteCode", code],
        { windowsHide: true, stdio: "inherit" },
      );
      assert.equal(build.status, 0);
      desktop = spawn(path.resolve(".tools/invite-preview.exe"), [], {
        windowsHide: true,
        cwd: dir,
        env: { ...process.env, APPDATA: dir, BEAR_CLIENT_URL: base },
      });
      for (let i = 0; i < 100; i++) {
        if (
          (await request("owner", { action: "sync" })).items.some(
            (item) => item.title === "来自 Windows 的协作任务",
          )
        )
          break;
        await wait(450);
      }
      assert(
        (await request("owner", { action: "sync" })).items.some(
          (item) => item.title === "来自 Windows 的协作任务",
        ),
        "Windows WebView2 join and edit",
      );
      console.log("PASS Wails Windows invite and edit");
    }
    owner.on("dialog", (d) => d.accept());
    await btn(owner, "停用邀请");
    await owner.getByLabel("加入需审批").check();
    await btn(owner, "生成邀请");
    const code2 = await owner.getByTestId("invite-code").innerText();
    assert.notEqual(code2, code);
    const other = await login("other");
    await btn(other, "加入清单");
    const field = other.getByLabel("邀请码或邀请链接");
    await field.fill("https://example.invalid/join#" + code2);
    await btn(other, "查看邀请");
    await other
      .getByText(/当前服务/)
      .first()
      .waitFor();
    await field.fill(link);
    await btn(other, "查看邀请");
    await other
      .getByText(/邀请已失效/)
      .first()
      .waitFor();
    const pasted =
      "邀请你加入小熊日程「露营」\n" +
      base +
      "/join#" +
      code2 +
      "\n邀请码 " +
      code2 +
      " · 需审批";
    await field.evaluate((input, message) => {
      const event = new Event("paste", { bubbles: true, cancelable: true });
      Object.defineProperty(event, "clipboardData", {
        value: { getData: () => message },
      });
      if (input.dispatchEvent(event)) input.value = message;
    }, pasted);
    assert.equal(await field.inputValue(), code2);
    await btn(other, "查看邀请");
    await btn(other, "申请加入");
    await other
      .getByText(/等待.*审批/)
      .first()
      .waitFor();
    assert.equal((await request("other", { action: "sync" })).items.length, 0);
    await btn(other, "撤回申请");
    await btn(other, "申请加入");
    await owner.evaluate(() => window.dispatchEvent(new Event("focus")));
    await owner
      .getByRole("button", { name: "同意加入", exact: true })
      .waitFor();
    await shot(owner, "review");
    await btn(owner, "同意加入");
    await other.evaluate(() => window.dispatchEvent(new Event("focus")));
    await other
      .getByText("准备帐篷", { exact: true })
      .first()
      .waitFor({ timeout: 15000 });
    assert.deepEqual(errors, []);
    console.log("PASS team invite", kit ? "WebKit" : "Chromium");
  } finally {
    if (desktop && desktop.exitCode === null) {
      desktop.kill();
      await once(desktop, "exit");
    }
    await b?.close();
    if (child.exitCode === null) {
      child.kill();
      await once(child, "exit");
    }
    fs.rmSync(dir, {
      recursive: true,
      force: true,
      maxRetries: 8,
      retryDelay: 200,
    });
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
