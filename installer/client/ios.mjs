import fs from "node:fs";
import path from "node:path";
import { copyTree, read, run, write, zip } from "./lib.mjs";
export function ios(cfg, out, tmp, sourceOnly) {
  const dir = path.join(tmp, "ios");
  fs.mkdirSync(dir, { recursive: true });
  for (const name of [
    "AppDelegate.swift",
    "Info.plist",
    "archive.sh",
    "README.md",
  ]) {
    fs.copyFileSync(path.join("apps/ios", name), path.join(dir, name));
  }
  copyTree("apps/ios/BearList.xcodeproj", path.join(dir, "BearList.xcodeproj"));
  const plist = path.join(dir, "Info.plist");
  write(plist, read(plist).replace("__BEAR_ORIGIN__", cfg.server));
  fs.copyFileSync(
    "apps/desktop/resources/icon.png",
    path.join(dir, "icon.png"),
  );
  write(
    path.join(dir, "Release.xcconfig"),
    "PRODUCT_BUNDLE_IDENTIFIER = " +
      cfg.applicationId +
      "\nMARKETING_VERSION = " +
      cfg.version +
      "\nCURRENT_PROJECT_VERSION = " +
      cfg.buildNumber +
      "\n",
  );
  if (sourceOnly) {
    zip(dir, path.join(out, "BearList-" + cfg.version + "-ios-xcode.zip"));
    return;
  }
  const method = process.env.BEAR_IOS_EXPORT || "release-testing";
  if (!["release-testing", "app-store-connect", "enterprise"].includes(method))
    throw Error("iOS 导出方式无效");
  run("bash", ["archive.sh", process.env.BEAR_IOS_TEAM, method], {
    cwd: dir,
    env: { ...process.env, BEAR_IOS_ID: cfg.applicationId },
  });
  const ipa = fs
    .readdirSync(path.join(dir, "export"))
    .find((f) => f.endsWith(".ipa"));
  if (!ipa) throw Error("没有找到导出的 IPA");
  fs.copyFileSync(
    path.join(dir, "export", ipa),
    path.join(out, "BearList-" + cfg.version + "-ios.ipa"),
  );
}
