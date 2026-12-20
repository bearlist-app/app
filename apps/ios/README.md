# 小熊清单 iOS

解压生成的工程包。在 Mac 上可先运行 `bash archive.sh --check`，使用 iOS 设备 SDK 编译并检查 arm64 程序、图标、版本、标识和服务地址。这一步无需证书，不生成可安装的 IPA。

在已安装 Xcode 的 Mac 上准备好 Apple 团队、签名证书和匹配应用标识的描述文件，运行 `bash archive.sh 团队ID release-testing`。安装包输出在 export 目录，测试分发需将安装设备登记在描述文件中。商店导出选择 app-store-connect，不会自动上传。

原生容器通过 WKWebView 访问发布配置的 HTTPS 服务，首次加载需要联网。工程包生成时自动写入地址、应用标识、版本号和构建号，归档脚本生成图标资源。
