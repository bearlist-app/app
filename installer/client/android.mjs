import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { bin, copyTree, hash, read, run, web, win, write } from "./lib.mjs";

// Check the actual ZIP names, before any host-side path normalization.
export function verifyAndroidAssets(listing, files) {
  const entries = new Set(listing.split(/\r?\n/));
  for (const name of entries) {
    if (name.includes("\\")) throw Error("APK 路径含反斜杠 " + name);
  }
  for (const file of files) {
    if (!entries.has("assets/" + file)) throw Error("APK 缺少资源 " + file);
  }
}

function sdk() {
  const env = process.env;
  const home = env.ANDROID_HOME || env.ANDROID_SDK_ROOT;
  if (home)
    return [
      path.join(home, "platforms/android-35/android.jar"),
      path.join(home, "build-tools/35.0.0"),
    ];
  if (!win)
    throw Error(
      "请先设置 ANDROID_HOME 并安装 android-35 和 build-tools 35.0.0",
    );
  const dir = path.resolve(".tools/android");
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, sha, check] of [
    [
      "platform-35_r02.zip",
      "0988cacad01b38a18a47bac14a0695f246bc76c1b06c0eeb8eb0dc825ab0c8e0",
      "android-35/android.jar",
    ],
    [
      "build-tools_r35_windows.zip",
      "5753c679a1b90bcf6fbc9945a2ce39dfb9e74f1df0831a1e1866ae5b594326f0",
      "android-15/apksigner.bat",
    ],
  ]) {
    const file = path.join(dir, name);
    if (!fs.existsSync(file) || hash(file) !== sha)
      run("curl.exe", [
        "-fsSL",
        "--retry",
        "2",
        "--proto",
        "=https",
        (env.BEAR_BUILD_REGION === "global"
          ? "https://dl.google.com/android/repository/"
          : "https://mirrors.cloud.tencent.com/AndroidSDK/") + name,
        "-o",
        file,
      ]);
    if (hash(file) !== sha) throw Error("Android 工具校验失败 " + name);
    if (!fs.existsSync(path.join(dir, check)))
      run("tar.exe", ["-xf", file, "-C", dir]);
  }
  return [
    path.join(dir, "android-35/android.jar"),
    path.join(dir, "android-15"),
  ];
}

export function android(cfg, out, tmp, initKey) {
  const [platform, tools] = sdk();
  const home =
    process.env.JAVA_HOME ||
    (win && fs.existsSync("C:/Program Files/Java/jdk-21")
      ? "C:/Program Files/Java/jdk-21"
      : "");
  const jdk = (name) => (home ? path.join(home, "bin", bin(name)) : bin(name));
  const tool = (name) => path.join(tools, bin(name));
  const dir = path.resolve(".tools/signing");
  const key = path.resolve(
    process.env.BEAR_ANDROID_STORE || path.join(dir, "bearlist.p12"),
  );
  const passwordPath = path.join(dir, "android.secret");
  let pass = process.env.BEAR_ANDROID_PASSWORD;
  const alias = process.env.BEAR_ANDROID_ALIAS || "bearlist";
  if (!fs.existsSync(key)) {
    if (
      !initKey ||
      process.env.BEAR_ANDROID_STORE ||
      pass ||
      fs.existsSync(passwordPath)
    )
      throw Error(
        "缺少 Android 发布证书。首次创建请加 --init-android，已有应用需恢复原证书",
      );
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    pass = randomBytes(32).toString("hex");
    fs.writeFileSync(passwordPath, pass, { flag: "wx", mode: 0o600 });
    run(
      jdk("keytool"),
      [
        "-genkeypair",
        "-alias",
        alias,
        "-keystore",
        key,
        "-storetype",
        "PKCS12",
        "-keyalg",
        "RSA",
        "-keysize",
        "3072",
        "-validity",
        "10950",
        "-dname",
        "CN=BearList Android, O=BearList",
        "-storepass:env",
        "SIGN_PASS",
      ],
      { env: { ...process.env, SIGN_PASS: pass } },
    );
  }
  if (!pass && !process.env.BEAR_ANDROID_STORE)
    pass = read(passwordPath).trim();
  if (!pass) throw Error("缺少 Android 证书密码");
  for (const sub of ["classes", "res/drawable", "dex"])
    fs.mkdirSync(path.join(tmp, sub), { recursive: true });
  fs.copyFileSync(
    "frontend/public/bear-512.png",
    path.join(tmp, "res/drawable/bear.png"),
  );
  write(
    path.join(tmp, "Release.java"),
    'package ltd.enas.bearlist; final class Release { static final String ORIGIN="' +
      cfg.server +
      '", UPDATES="' +
      cfg.updates +
      '", VERSION="' +
      cfg.version +
      '"; static final int BUILD=' +
      cfg.buildNumber +
      "; }",
  );
  const cwd = { cwd: tmp };
  run(tool("aapt2"), ["compile", "--dir", "res", "-o", "res.zip"], cwd);
  run(
    tool("aapt2"),
    [
      "link",
      "-o",
      "app.apk",
      "-I",
      path.relative(tmp, platform),
      "--manifest",
      path.relative(tmp, "apps/android/AndroidManifest.xml"),
      "--rename-manifest-package",
      cfg.applicationId,
      "--min-sdk-version",
      "26",
      "--target-sdk-version",
      "35",
      "--version-code",
      String(cfg.buildNumber),
      "--version-name",
      cfg.version,
      "res.zip",
    ],
    cwd,
  );
  run(
    jdk("javac"),
    [
      "-encoding",
      "UTF-8",
      "--release",
      "8",
      "-Xlint:-options",
      "-classpath",
      platform,
      "-d",
      "classes",
      path.resolve("apps/android/MainActivity.java"),
      "Release.java",
    ],
    cwd,
  );
  run(jdk("jar"), ["cf", "classes.jar", "-C", "classes", "."], cwd);
  run(
    jdk("java"),
    [
      "-cp",
      path.join(tools, "lib/d8.jar"),
      "com.android.tools.r8.D8",
      "--min-api",
      "26",
      "--lib",
      platform,
      "--output",
      "dex",
      "classes.jar",
    ],
    cwd,
  );
  // Windows aapt2 -A can write assets/assets\index.js, which Android's
  // AssetManager cannot open. jar uses ZIP separators on every host.
  copyTree(web, path.join(tmp, "assets"));
  run(jdk("jar"), ["uf", "app.apk", "assets", "-C", "dex", "classes.dex"], cwd);
  run(tool("zipalign"), ["-f", "4", "app.apk", "aligned.apk"], cwd);
  const apk = path.join(out, "BearList-" + cfg.version + "-android.apk");
  const signer = path.join(tools, "lib/apksigner.jar");
  run(
    jdk("java"),
    [
      "-jar",
      signer,
      "sign",
      "--ks",
      key,
      "--ks-key-alias",
      alias,
      "--ks-pass",
      "env:SIGN_PASS",
      "--v4-signing-enabled",
      "false",
      "--out",
      apk,
      "aligned.apk",
    ],
    { cwd: tmp, env: { ...process.env, SIGN_PASS: pass } },
  );
  run(jdk("java"), [
    "-jar",
    signer,
    "verify",
    "--verbose",
    "--print-certs",
    apk,
  ]);
  const files = fs.readdirSync(web, { recursive: true })
    .filter((name) => fs.statSync(path.join(web, name)).isFile())
    .map((name) => name.split(path.sep).join("/"));
  verifyAndroidAssets(
    run(jdk("jar"), ["tf", apk], { stdio: "pipe" }),
    ["index.html", ...files],
  );
  const badging = run(
    tool("aapt2"),
    ["dump", "badging", path.relative(tmp, apk)],
    { cwd: tmp, stdio: "pipe" },
  );
  // Check the packaged manifest, not only the source used by the frontend tests.
  const permissions = run(
    tool("aapt2"),
    ["dump", "permissions", path.relative(tmp, apk)],
    { cwd: tmp, stdio: "pipe" },
  );
  for (const name of ["RECORD_AUDIO", "MODIFY_AUDIO_SETTINGS"]) {
    if (!permissions.includes("uses-permission: name='android.permission." + name + "'"))
      throw Error("APK 缺少 WebView 录音所需的权限 " + name);
  }
  if (!/application(?:-icon-\d+:|:.*icon=)'res\/drawable[^']*\/bear\.png'/.test(badging))
    throw Error("APK 缺少小熊启动图标");
  if (
    !badging.includes("name='" + cfg.applicationId + "'") ||
    !badging.includes("versionName='" + cfg.version + "'")
  )
    throw Error("APK 标识或版本错误");
}
