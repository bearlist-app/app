import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { copyTree, web, read, write, zip } from "./lib.mjs";

export function pwa(cfg, out, tmp) {
  const require = createRequire(path.resolve("frontend/package.json"));
  const { createElement } = require("react");
  const { renderToStaticMarkup } = require("react-dom/server");
  const { QRCodeSVG } = require("qrcode.react");
  const home = cfg.server + "/app";
  const qr = renderToStaticMarkup(
    createElement(QRCodeSVG, {
      value: home,
      size: 216,
      level: "M",
      marginSize: 4,
    }),
  );
  const dir = path.join(tmp, "pwa");
  const assets = path.join(dir, "mobile-web");
  copyTree(web, assets);
  const file = path.join(assets, "manifest.webmanifest");
  const manifest = JSON.parse(read(file));
  for (const size of [192, 512]) {
    const src = "/bear-" + size + ".png";
    const img = fs.readFileSync(path.join(assets, src.slice(1)));
    if (!manifest.icons.some(i => i.src === src && i.sizes === size + "x" + size) ||
        img.readUInt32BE(16) !== size || img.readUInt32BE(20) !== size)
      throw Error("PWA 启动图标不匹配 " + src);
  }
  write(
    file,
    JSON.stringify(
      { ...manifest, id: home, start_url: home, scope: home },
      null,
      2,
    ),
  );
  write(
    path.join(dir, "compose.mobile.yaml"),
    "services:\n  cloud:\n    environment:\n      BEAR_MOBILE_DIR: /mobile\n    volumes:\n      - ./mobile-web:/mobile:ro\n",
  );
  write(
    path.join(dir, "部署说明.txt"),
    "将 mobile-web 和 compose.mobile.yaml 解压至对应 Cloud 的 compose.yaml 旁，运行 docker compose -f compose.yaml -f compose.mobile.yaml up -d --wait 。服务需要支持 BEAR_MOBILE_DIR。通过 " +
      home +
      " 访问，所有账号和同步请求均发往同一域名。",
  );
  zip(dir, path.join(out, "BearList-" + cfg.version + "-mobile-pwa.zip"));
  write(
    path.join(out, "手机安装.html"),
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>安装小熊清单</title><style>body{font:16px/1.8 system-ui;color:#162748;background:#f0f4ff;text-align:center;margin:0;padding:7vh 16px}main{background:white;margin:auto;padding:36px 20px;max-width:410px;border-radius:24px;box-shadow:0 16px 48px #2c439514}h1{font-size:25px;margin:6px}small{color:#617394}a{color:#3659d9;text-decoration:none;overflow-wrap:anywhere}p{font-size:14px;line-height:2;color:#485775}svg{display:block;margin:auto}</style><main><small>小熊清单 · ' +
      cfg.version +
      "</small><h1>扫码安装到手机</h1>" +
      qr +
      '<a href="' +
      home +
      '">' +
      home +
      "</a><p>iPhone 请在 Safari 中选择「分享 → 添加到主屏幕」<br>Android 请在浏览器菜单选择「安装应用」</p></main></html>",
  );
}
