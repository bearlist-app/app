import fs from "node:fs";
import path from "node:path";
import { hash, read, run, win } from "./lib.mjs";

export function desktop(cfg, out) {
  const os = win ? "windows" : process.platform;
  const arch = os === "darwin" && process.env.GOARCH === "arm64"
    ? "arm64"
    : process.arch === "x64" ? "amd64" : process.arch;
  const ext = { windows: "msi", darwin: "pkg", linux: "deb" }[os];
  if (!ext || !["amd64", "arm64"].includes(arch) || (win && arch !== "amd64"))
    throw Error("当前桌面平台暂不支持打包");
  const target = os + "-" + arch;
  const base =
    "BearList-" +
    cfg.version +
    "-" +
    (os === "darwin" ? "macos" : os) +
    "-" +
    arch +
    "." +
    ext;
  let binary;
  if (win) {
    fs.mkdirSync("build/installer", { recursive: true });
    binary = "build/installer/BearList.exe";
    run("go", ["run", "./tools/resources"]);
    run("go", ["test", "-tags", "clientrelease", "./apps/desktop"]);
    run("go", [
      "build",
      "-trimpath",
      "-tags",
      "clientrelease,desktop,production",
      "-ldflags",
      `-s -w -H windowsgui -X main.releaseCloudURL=${cfg.server} -X main.releaseUpdateURL=${cfg.updates}`,
      "-o",
      binary,
      "./apps/desktop",
    ]);
    const ps = process.env.BEAR_PWSH || "pwsh.exe";
    const wix = process.env.BEAR_WIX ? ["-Wix", process.env.BEAR_WIX] : [];
    run(ps, [
      "-NoProfile",
      "-File",
      "installer/windows.ps1",
      "-ReuseBuild",
      ...wix,
    ]);
    run(ps, ["-NoProfile", "-File", "installer/verify-windows.ps1"]);
  } else {
    run("bash", ["build.sh", "--client-only"], {
      env: { ...process.env, BEAR_RELEASE_ORIGIN: cfg.server, BEAR_UPDATE_ORIGIN: cfg.updates },
    });
    binary = path.join(
      "build",
      target,
      os === "linux" ? "bearlist" : "小熊日程.app/Contents/MacOS/BearList",
    );
    run("bash", ["installer/unix.sh", "--reuse-build"]);
  }
  const contents = fs.readFileSync(binary);
  for (const url of [cfg.server, cfg.updates])
    if (!contents.includes(Buffer.from(url + "\0")))
      throw Error("未在客户端中找到预置的服务地址");
  const pkg = path.join(out, base);
  fs.copyFileSync(path.join("build", base), pkg);
  if (
    read("build/" + base + ".sha256")
      .split(/\s/)[0]
      .toLowerCase() !== hash(pkg)
  )
    throw Error("安装包校验失败");
  const key = process.env.BEAR_UPDATE_KEY || ".tools/bear-update.key";
  if (process.env.BEAR_UPDATE_KEY || fs.existsSync(key)) {
    run("go", [
      "run",
      "./tools/release",
      "-dir",
      out,
      "-key",
      key,
      "-platform",
      target,
    ]);
  } else console.warn("未配置更新签名密钥，仅生成手动安装包。");
}
