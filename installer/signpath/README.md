# Windows 签名与发布

[Code signing policy](../../CODE_SIGNING.md) · [SignPath GitHub Actions 文档](https://docs.signpath.io/trusted-build-systems/github) · [签名文件配置示例](https://docs.signpath.io/artifact-configuration/examples)

当前尚未获得基金会签名。以下配置要在申请获批、项目开通后完成。基金会持有证书，仓库无需保存证书或私钥。

## 一次性配置

1. 在 GitHub 和 SignPath 开启多因素认证，保护 `main` 和 `codex/release/desktop`，限制推送与工作流修改。在 SignPath 接入 GitHub App，仅信任 bearlist-app/app 的 GitHub 托管构建机、`.github/workflows/clients.yml`、指定发布分支的 push。关闭其他来源，开启逐次人工审批。
2. 在 SignPath 管理台创建 Artifact Configuration，导入 [artifact.xml](artifact.xml)。与基金会确认其 MSI 解析出的路径、版本字段和证书名称。配置限定一个内嵌主程序，先签 EXE 再签 MSI。更改 XML 后也要同步更新管理台。
3. 在 GitHub Actions Variables 写入 `SIGNPATH_ORGANIZATION_ID`、`SIGNPATH_PROJECT_SLUG`、`SIGNPATH_POLICY_SLUG` 和 `SIGNPATH_ARTIFACT_SLUG`。在 Actions Secrets 设置 `SIGNPATH_API_TOKEN`，专用账号仅拥有提交此策略请求及读取其结果所需的权限，不授予审批、修改配置或管理权限。不要使用审批人令牌。
4. 首次发布由审批人检查每个嵌入文件及双层签名。若证书名称或版本格式与配置不同，先向基金会确认，再经审查修改校验。不得跳过校验。

## 每次发布

- PR、主分支、标签和手动运行仅做普通构建。Windows 任务会测试未签名包被拒绝。基金会批准并配置完成后，将 Actions 变量 `SIGNPATH_ENABLED` 设为 `true`。启用前，桌面分支只生成未签名 MSI，须在官网草稿中注明。启用后，仅当推送到 `codex/release/desktop` 时才自动提交该次构建的 MSI，等待审批最多 30 分钟。启用后缺少配置、审批拒绝、超时或验签失败时 Windows 发布任务失败。禁止将临时的 unsigned 产物用作下载包。
- 审批前对照提交、版本、工作流、构建日志与 SignPath 请求。核实后在 SignPath 批准。如有异常立即拒绝并检查令牌与项目授权。
- 通过后检查返回文件名、MSI 和 EXE 的信任链、时间戳证书、发布者、相同证书指纹、版本和随包文档，重算 `clients.json` 和 `SHA256SUMS.txt`。后续更新清单签名应使用同一次成功运行的 `client-windows-amd64`。官网草稿仍需单独审核。
- 本地验证可从仓库根目录运行 `pwsh -File installer/verify-windows.ps1`。验签需保留本次构建目录，并向脚本传入 `-Signed -PackagePath <返回的 MSI 路径>`。
