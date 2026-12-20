import fs from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("../../", import.meta.url));
export const win = process.platform === "win32";
export const bin = (name) => name + (win ? ".exe" : "");
export const web = path.join(root, "frontend", "dist-client");
export const write = (file, text) => fs.writeFileSync(file, text, "utf8");
export const read = (file) => fs.readFileSync(file, "utf8");
export const hash = (file) =>
  createHash("sha256").update(fs.readFileSync(file)).digest("hex");
export function run(cmd, args, opts = {}) {
  const child = spawnSync(cmd, args, {
    stdio: "inherit",
    windowsHide: true,
    ...opts,
  });
  if (child.error) throw child.error;
  if (child.status !== 0)
    throw Error(path.basename(cmd) + " 执行失败 (" + child.status + ")");
  return child.stdout?.toString().trim();
}
export function copyTree(source, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const e of fs.readdirSync(source, { withFileTypes: true })) {
    if (
      e.name.startsWith(".") ||
      e.name === "xcuserdata" ||
      /[.](pem|p8|p12|key|jks|mobileprovision|keystore|secret|pfx)$/i.test(
        e.name,
      ) ||
      e.name === "DerivedData"
    )
      continue;
    const from = path.join(source, e.name),
      to = path.join(dest, e.name);
    if (e.isFile()) fs.copyFileSync(from, to);
    else if (e.isDirectory()) copyTree(from, to);
  }
}
export function zip(source, dest) {
  const file = path.resolve(dest);
  if (win) run("tar.exe", ["-a", "-cf", file, "-C", source, "."]);
  else run("zip", ["-q", "-r", file, "."], { cwd: source });
}
export function origin(value) {
  // Reject paths, credentials, shell characters and ambiguous URL normalization.
  if (!/^https:\/\/[a-z0-9.-]+(?::\d{1,5})?\/?$/i.test(value || ""))
    throw Error("发布地址必须为 HTTPS 根地址，不含路径、凭据或参数");
  const u = new URL(value);
  if (
    u.port === "0" ||
    !u.hostname.includes(".") ||
    u.hostname
      .split(".")
      .some((s) => !/^([a-z0-9]|[a-z0-9][a-z0-9-]{0,61}[a-z0-9])$/.test(s)) ||
    /^127\.|^0\.|^169\.254\.|\.localhost$/.test(u.hostname)
  )
    throw Error("请配置手机和电脑可访问的服务地址");
  return u.origin;
}
export function config(file, env) {
  const version = JSON.parse(
    read(path.join(root, "frontend/package.json")),
  ).version;
  const { applicationId, buildNumber, updates } = JSON.parse(read(file));
  const address = env.BEAR_PUBLIC_URL?.trim();
  if (!address) throw Error("请在构建环境设置 BEAR_PUBLIC_URL");
  const url = origin(address);
  if (
    !/^\d+\.\d+\.\d+$/.test(version) ||
    !Number.isInteger(buildNumber) ||
    buildNumber < 1 ||
    buildNumber > 2100000000 ||
    !/^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9]*)+$/.test(applicationId)
  )
    throw Error("请检查客户端版本、构建号与应用标识");
  return { server: url, updates: origin(updates), applicationId, version, buildNumber };
}
export function setup() {
  process.chdir(root);
  // CI exports its measured region before invoking nested packaging tools.
  const global = process.env.BEAR_BUILD_REGION === "global" ||
    (!process.env.BEAR_BUILD_REGION && process.env.GITHUB_ACTIONS === "true");
  for (const line of read("tools/mirrors.sh").split(/\r?\n/)) {
    const m = line.trimStart().match(/^export ([A-Z_]+)='([^']+)'$/);
    if (m && (global || !line.startsWith(" "))) process.env[m[1]] = m[2];
  }
  if (global) delete process.env.PLAYWRIGHT_DOWNLOAD_HOST;
  if (win && fs.existsSync(".tools/go/bin/go.exe")) {
    process.env.PATH = path.resolve(".tools/go/bin") + ";" + process.env.PATH;
    process.env.GOCACHE = path.resolve(".tools/cache");
    process.env.GOPATH = path.resolve(".tools/gopath");
  }
}
export function compileUI() {
  for (const args of [["ci"], ["run", "build:client"]]) {
    run(
      win ? "cmd.exe" : "npm",
      win ? ["/d", "/c", "npm.cmd", ...args] : args,
      { cwd: path.join(root, "frontend") },
    );
  }
  if (fs.existsSync(path.join(web, "admin")))
    throw Error("客户端目录含有管理台资源");
}

// Windows scanners can briefly hold a newly written archive open.
// Keep publication atomic and never fall back to copying a partial directory.
export async function publishDirectory(from, to, rename = fs.promises.rename) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await rename(from, to);
    } catch (error) {
      if (
        attempt >= 6 ||
        !["EPERM", "EBUSY", "EACCES"].includes(error.code) ||
        fs.existsSync(to)
      )
        throw error;
      await sleep(50 * 2 ** attempt);
    }
  }
}
