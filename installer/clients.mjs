import fs from "node:fs";
import path from "node:path";
import { parseArgs, parseEnv } from "node:util";
import {
  setup,
  read,
  write,
  hash,
  config,
  compileUI,
  publishDirectory,
  win,
} from "./client/lib.mjs";
import { android } from "./client/android.mjs";
import { desktop } from "./client/desktop.mjs";
import { pwa } from "./client/pwa.mjs";
import { ios } from "./client/ios.mjs";

async function release() {
  setup();
  const { values: args } = parseArgs({
    options: {
      server: { type: "string" },
      targets: { type: "string" },
      "reuse-web": { type: "boolean" },
      "init-android": { type: "boolean" },
      "check-online": { type: "boolean" },
      check: { type: "boolean" },
    },
  });
  // Only consume this one public setting. Never source a Cloud environment file as code.
  const env = {};
  for (const file of [".env", ".env.release"]) {
    if (!fs.existsSync(file)) continue;
    const value = parseEnv(read(file)).BEAR_PUBLIC_URL;
    if (value) env.BEAR_PUBLIC_URL = value;
  }
  if (process.env.BEAR_PUBLIC_URL)
    env.BEAR_PUBLIC_URL = process.env.BEAR_PUBLIC_URL;
  const cfg = config("installer/clients.json", env, args.server);
  const defaults = win
    ? "desktop,android,pwa,ios-source"
    : process.platform === "darwin"
      ? "desktop,ios,pwa"
      : "desktop,pwa";
  const targets = [...new Set((args.targets ?? defaults).split(","))];
  const choices = ["desktop", "android", "pwa", "ios", "ios-source"];
  if (targets.some((t) => !choices.includes(t)))
    throw Error("客户端选项为 " + choices.join(", "));
  if (
    targets.includes("ios") &&
    (process.platform !== "darwin" ||
      !/^[A-Z0-9]{10}$/.test(process.env.BEAR_IOS_TEAM || ""))
  )
    throw Error(
      "IPA 需要 macOS、Xcode 和 BEAR_IOS_TEAM，其他系统可选择 ios-source",
    );
  if (targets.includes("ios") && targets.includes("ios-source"))
    throw Error("ios 和 ios-source 请选择一个");
  console.log(
    "小熊清单",
    cfg.version,
    "构建",
    cfg.buildNumber,
    targets.join(", "),
    "→",
    process.env.BEAR_PUBLIC_URL ? "已使用部署配置" : cfg.server,
  );
  if (args["check-online"]) {
    for (const route of ["/healthz", "/app"]) {
      const r = await fetch(cfg.server + route, {
        redirect: "error",
        signal: AbortSignal.timeout(12000),
      });
      if (
        !r.ok ||
        (route === "/healthz"
          ? r.headers.get("x-bear-service") !== "cloud"
          : !(await r.text()).includes("小熊清单"))
      )
        throw Error("无法验证服务 " + route);
    }
  }
  if (args.check) return;
  const folder = process.env.BEAR_OUTPUT || "build/clients";
  if (!/^build\/clients(?:-ci-\d+)?$/.test(folder))
    throw Error("客户端输出目录无效");
  fs.mkdirSync(folder, { recursive: true });
  fs.mkdirSync("build/clients", { recursive: true });
  const lock = "build/clients/.building";
  try {
    fs.mkdirSync(lock);
  } catch (e) {
    if (e.code === "EEXIST")
      throw Error("已有发布任务运行，请勿并行写入同一工作区");
    throw e;
  }
  try {
    const tmp = fs.mkdtempSync(path.resolve("build/client-work-"));
    const out = path.join(tmp, "output");
    fs.mkdirSync(out);
    if (targets.some((t) => ["pwa", "desktop", "android"].includes(t))) {
      if (!args["reuse-web"]) compileUI();
      else if (
        !fs.existsSync("frontend/dist-client/sw.js") ||
        fs.existsSync("frontend/dist-client/admin")
      )
        throw Error("缺少可复用的客户端资源");
    }
    for (const t of targets) {
      console.log("正在生成", t);
      if (t === "desktop") desktop(cfg, out);
      else if (t === "android") android(cfg, out, tmp, args["init-android"]);
      else if (t === "pwa") pwa(cfg, out, tmp);
      else ios(cfg, out, tmp, t === "ios-source");
    }
    const files = fs
      .readdirSync(out)
      .sort()
      .map((name) => ({ name, sha256: hash(path.join(out, name)) }));
    write(
      path.join(out, "clients.json"),
      JSON.stringify(
        { ...cfg, targets, checkedOnline: !!args["check-online"], files },
        null,
        2,
      ) + "\n",
    );
    write(
      path.join(out, "SHA256SUMS.txt"),
      [
        ...files,
        { name: "clients.json", sha256: hash(path.join(out, "clients.json")) },
      ]
        .map((f) => f.sha256 + "  " + f.name + "\n")
        .join(""),
    );
    const dest = path.resolve(
      folder,
      cfg.version + "-" + process.platform + "-" + Date.now(),
    );
    await publishDirectory(out, dest);
    console.log("客户端发布包已生成", dest);
  } finally {
    fs.rmdirSync(lock);
  }
}
release().catch((e) => {
  console.error("客户端打包失败", e.message, e.cause?.code || "");
  process.exitCode = 1;
});
