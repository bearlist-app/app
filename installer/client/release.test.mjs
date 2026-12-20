import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import { config, origin, root, read, publishDirectory } from "./lib.mjs";
import path from "node:path";
import { spawnSync } from "node:child_process";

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
test("各端共享配置，命令行优先，不读取收款密钥", () => {
  const f = path.join(root, "installer/clients.json");
  const defaultCfg = JSON.parse(read(f));
  assert.equal(config(f, {}).server, defaultCfg.server);
  const env = {
    BEAR_PUBLIC_URL: "https://env.example",
    BEAR_WXPAY_API_KEY: "test-never-embed",
  };
  assert.equal(config(f, env).server, env.BEAR_PUBLIC_URL);
  const cfg = config(f, env, "https://flag.example");
  assert.equal(cfg.server, "https://flag.example");
  assert.equal(cfg.updates, defaultCfg.updates);
  assert.notEqual(cfg.updates, cfg.server);
  assert(!JSON.stringify(cfg).includes("test-never-embed"));
});
test("无效的地址和未知目标在编译前终止", () => {
  for (const args of [
    ["--server", "http://wrong.test"],
    ["--targets", "cloud"],
  ]) {
    const result = spawnSync(
      process.execPath,
      ["installer/clients.mjs", "--check", ...args],
      { cwd: root },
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
