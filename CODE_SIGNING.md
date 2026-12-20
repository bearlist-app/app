# Code signing policy

小熊清单（BearList）正在准备 SignPath Foundation 免费代码签名申请。当前 Windows 2.2.1 安装包没有 Authenticode 签名。请核对具体文件的「属性 → 数字签名」，不要仅凭此页判断文件已签名。

以下署名仅适用于获批后通过该服务实际签署的 Windows 发行文件。

Free code signing provided by [SignPath.io](https://signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).

## 项目职责

| Role | GitHub |
| --- | --- |
| Authors / Committers | [massinger](https://github.com/massinger) |
| Reviewers | [massinger](https://github.com/massinger) |
| Approvers | [massinger](https://github.com/massinger) |

目前由一人兼任以上角色。参与者须在 GitHub 和 SignPath 启用多因素认证。外部贡献须经维护者审查。仅使用本项目公开源码在 GitHub 托管构建机上生成的安装包申请签名，不接受外部提供的二进制文件。审批人需逐次检查源码、提交号、版本和构建记录，在 SignPath 手动批准。签名和官网审核相互独立。

## 范围与核验

- Windows 目标为小熊清单的 MSI 及其内的主程序。只签署自有代码。macOS、Linux、移动端、独立服务端及第三方软件均不属于本次签名申请。
- 签名完成后验证 MSI 与内嵌程序的发布者、时间戳、签名信任和产品版本，重新计算文件摘要，再按客户端更新流程签署更新清单。更新清单不能替代 Windows 发布者签名。
- 出现异常时停止分发并通过 GitHub 仓库提交不含隐私信息的问题，注明版本和 SHA-256。请勿绕过系统安全警告。

[客户端隐私说明 / Privacy policy](PRIVACY.md) · [签名配置与审批](installer/signpath/README.md) · [版本历史](https://bearlist.tencent.enas.ltd/history)
