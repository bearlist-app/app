import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import { config, origin, root, read, publishDirectory } from "./lib.mjs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { verifyAndroidAssets } from "./android.mjs";

test("APK 按 Android 原始路径检查嵌套脚本、样式和字体", () => {
  const files = ["index.html", "assets/main.js", "assets/main.css", "assets/font.woff2"];
  const entries = files.map((file) => "assets/" + file);
  verifyAndroidAssets(entries.join("\r\n"), files);
  const windows = entries.map((name) => name.replace("assets/assets/", "assets/assets\\"));
  assert.throws(() => verifyAndroidAssets(windows.join("\n"), files), /反斜杠/);
  assert.throws(() => verifyAndroidAssets(entries.slice(0, -1).join("\n"), files), /font.woff2/);
});

test("发布地址规范化并拒绝不安全或含路径的目标", () => {
  assert.equal(origin("https://Example.org:443/"), "https://example.org");
  assert.equal(origin("https://example.org:9443/"), "https://example.org:9443");
  for (const candidate of [
    "",
    "http://127.0.0.1:8788",
    "https://localhost",
    "https://127.0.0.1",
    "https://127.1",
    "https://x.example/app",
    "https://u:p@host.test",
    "https://host.test?api=1",
    "https://host.test/#hash",
    "https://bad.example -X main.override=yes",
    "https://bad.example:0",
  ]) {
    assert.throws(() => origin(candidate), candidate);
  }
});
test("各端只从 BEAR_PUBLIC_URL 获取 Cloud 地址，不读取收款密钥", () => {
  const f = path.join(root, "installer/clients.json");
  assert(!Object.hasOwn(JSON.parse(read(f)), "server"));
  assert.throws(() => config(f, {}), /BEAR_PUBLIC_URL/);
  assert.throws(() => config(f, { BEAR_PUBLIC_URL: " " }), /BEAR_PUBLIC_URL/);
  assert.throws(() => config(f, { BEAR_PUBLIC_URL: "http://invalid.test" }));
  const env = {
    BEAR_PUBLIC_URL: "https://env.example",
    BEAR_WXPAY_API_KEY: "test-never-embed",
  };
  const cfg = config(f, env);
  assert.equal(cfg.server, env.BEAR_PUBLIC_URL);
  assert.equal(cfg.updates, JSON.parse(read(f)).updates);
  assert.notEqual(cfg.updates, cfg.server);
  assert(!JSON.stringify(cfg).includes("test-never-embed"));
});
test("打包检查缺少地址时停止，成功时不在日志中输出地址", () => {
  const check = (url, ...args) => spawnSync(
    process.execPath, ["installer/clients.mjs", "--check", "--targets", "pwa", ...args],
    { cwd: root, encoding: "utf8", env: { ...process.env, BEAR_PUBLIC_URL: url } },
  );
  const missing = check("");
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /BEAR_PUBLIC_URL/);
  const url = "https://build-only.example";
  const ok = check(url);
  assert.equal(ok.status, 0, ok.stderr);
  assert(!(ok.stdout + ok.stderr).includes(url));
  assert.equal(check(url, "--server", "https://override.example").status, 1);
});
test("无效的地址和未知目标在编译前终止", () => {
  for (const args of [
    ["--server", "http://wrong.test"],
    ["--targets", "cloud"],
  ]) {
    const result = spawnSync(
      process.execPath,
      ["installer/clients.mjs", "--check", ...args],
      { cwd: root, env: { ...process.env, BEAR_PUBLIC_URL: "https://test.example" } },
    );
    assert.equal(result.status, 1);
  }
});
test("安装程序及手机端均由统一地址驱动", () => {
  assert.match(
    read(path.join(root, "apps/android/MainActivity.java")),
    /Release\.ORIGIN/,
  );
  assert.match(read(path.join(root, "apps/ios/Info.plist")), /__BEAR_ORIGIN__/);
  assert.match(
    read(path.join(root, "apps/desktop/account.go")),
    /return releaseCloudURL/,
  );
  assert(!fs.existsSync(path.join(root, "frontend/dist-client/admin")));
});

test("归档目录被短暂占用时重试，其他错误立即返回", async () => {
  let calls = 0;
  const dest = path.join(root, "build", "retry-test-" + process.pid);
  await publishDirectory("staging", dest, async () => {
    if (++calls === 1) throw Object.assign(Error("busy"), { code: "EPERM" });
  });
  assert.equal(calls, 2);
  const stop = Object.assign(Error("full"), { code: "ENOSPC" });
  await assert.rejects(publishDirectory("staging", dest, async () => {
    calls++;
    throw stop;
  }), stop);
  assert.equal(calls, 3);
});
