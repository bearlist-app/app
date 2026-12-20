# 小熊清单社区版

Go、Wails 和 React 构建的多端清单。支持任务、日历、习惯、桌面小组件和账号同步。使用独立应用标识及本地数据目录。登录与同步需要兼容的 HTTPS 服务。

## 本地构建

安装 go.mod 指定的 Go、Node.js 24 和 npm。Windows 另需 PowerShell 7、WiX 3.14 和 WebView2，设置 BEAR_WIX 指向 WiX 的 bin 目录。Linux 需 GTK3、WebKitGTK 4.1、AppIndicator 开发包。macOS 需 Xcode。依赖通过 tools/mirrors.sh 和 frontend/.npmrc 指定的国内镜像下载。

~~~sh
node --test installer/client/release.test.mjs
node installer/clients.mjs --targets desktop,pwa,ios-source
node installer/clients.mjs --targets android --init-android
~~~

输出在 build/clients。Android 需要 JDK 21、Android SDK 35 与 Build Tools 35.0.0。首次本地测试用 --init-android 生成测试证书，保管好 .tools/signing。iOS 归档见 apps/ios/README.md。

## 自动打包

main、codex/release/desktop 和 PR 验证打包。版本标签 vX.Y.Z 必须匹配 frontend/package.json。打标签时生成 GitHub Release，手动从 main 运行仅保存构建产物。发布前递增 installer/clients.json 的 buildNumber。

正式签署社区 APK 需要本仓库独立的 ANDROID_P12_BASE64 和 ANDROID_PASSWORD 两个 Actions secrets。别名变量 ANDROID_ALIAS 默认 bearlist。测试构建使用临时证书。配置 BEAR_IOS_TEAM 后，可用 ios-signing 环境的 IOS_P12_BASE64、IOS_P12_PASSWORD 和 IOS_PROFILE_BASE64 导出 IPA。签名后的 IPA 仅保留在构建产物。

默认账号服务由 installer/clients.json 指定。可通过 BEAR_PUBLIC_URL 或 --server 指向独立的 HTTPS 根地址。Android 内置网页，iOS 容器和 PWA 访问服务端的 /app，请给社区版部署对应的 PWA 资源并配置独立站点，避免覆盖其他部署。
