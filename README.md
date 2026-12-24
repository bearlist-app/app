# 小熊日程客户端

这里维护 Windows、macOS、Linux、Android、iOS 和 PWA 共用的清单界面、桌面程序与安装脚本。各端打包时统一使用 `BEAR_PUBLIC_URL` 连接 Cloud，账号与高级功能权限由服务端验证。统计和时间线打开时会发送相对日期、完成状态或临时分组编号，用于服务端计算，即使关闭定时同步也会发送。计算请求不包含任务标题、备注或附件。

[MIT License](LICENSE) · [Code signing policy](CODE_SIGNING.md) · [客户端隐私说明](PRIVACY.md) · [安装包下载](https://bearlist.tencent.enas.ltd/download)

本仓库的客户端自有代码采用 MIT 许可，版权署名为 BearList contributors。可在保留许可和版权声明的前提下使用、修改和分发。第三方依赖、字体和其他单独标明许可的文件沿用原许可。此许可范围不包括独立仓库中的服务端、托管服务、会员权益或商标授权。

Windows 安装包附带 LICENSE.txt、THIRD-PARTY-NOTICES.txt 与 PRIVACY.md。字体许可见 frontend/public，前端依赖版本见 frontend/package-lock.json，Go 依赖见 go.mod 与 go.sum。日历解析库 [ical.js](https://github.com/kewisch/ical.js) 使用 MPL-2.0，原始源码按锁文件中的版本获取。

## 邀请加入协作清单

进入已创建的协作清单，所有者点击「邀请成员」，选择 24 小时、7 天或 30 天有效期。默认由收到邀请的人确认加入，打开「加入需审批」可改为逐人同意。生成一次后可重复分享、复制邀请或展示二维码。规则需要改变时请先停用旧邀请。仅向信任的人分享。

接收人可打开链接，也可在「更多 → 加入清单」或侧栏「加入清单」粘贴同一服务的邀请链接或 8 位码。手机「扫一扫」同时支持清单邀请和电脑登录。加入后可编辑这份清单，个人清单保持独立。已有成员重复打开有效邀请会直接进入清单。停用邀请不会移除已有成员，移除成员会阻止其通过同一邀请再次加入。

请先升级 Cloud，再更新安装包。系统分享可选择已安装的分享目标，微信内打不开应用时可使用邀请码。手机系统唤起只接受与当前 Cloud 匹配的地址。桌面浏览器可以在 Cloud 中确认，桌面客户端可粘贴链接或邀请码。

## 手机授权电脑登录

电脑选择「扫码登录」，在已登录的手机端点击右上角「扫一扫」或「更多 → 扫一扫」。扫描后核对账号和设备，在手机上确认或取消。确认后电脑自动登录。二维码三分钟内有效，刷新后旧码失效。仅扫描自己电脑显示的登录二维码。相机画面只在手机本地识别。

## 网页离线更新

联网打开 `/app` 时优先获取最新页面。恢复联网、重新回到页面或前台使用期间会检查更新。新版入口、样式、脚本与图标全部通过校验后自动接管。空闲登录页会刷新，有输入或已进入清单的页面会保留当前操作，下次打开时使用新版。

断网、请求超时或服务暂时不可用时回退到最近完整安装的页面。首次使用需联网。清单和离线登录信息由原有本地存储管理，更新只清理本应用的旧页面缓存。登录、同步和管理接口不写入缓存。

在 `frontend` 执行 `npm ci` 和 `npm run build:client` 后，回到仓库根目录，在已安装 Playwright 和 Chromium 的环境中运行 `node tests/service-worker.cjs`。可用 `BEAR_PREVIOUS_DIST` 指向旧版本构建目录的绝对路径，额外验证跨版本接管。

## 构建与测试

GitHub 构建机比较国内和海外 npm 的同一文件下载速度，按结果选择 Node.js、npm 和 Go 的下载源。测速无结果时 GitHub 默认使用官方海外源，其他环境默认国内源。Linux 依赖独立比较 Ubuntu 官方镜像与国内镜像，保留 APT 签名校验。

正式构建从客户端仓库的 GitHub Actions Secret `BEAR_PUBLIC_URL` 注入 Cloud 的 HTTPS 根地址。缺失时终止打包。PR 仅用不可解析的测试域名验证打包，不上传产物。手动构建时在当前进程设置同名环境变量，不再读取配置文件中的服务地址或接受 `--server` 覆盖。地址会写入构建产物，不能包含登录凭据。更换地址后需重新构建客户端。

使用 Go 版本见 go.mod，Node.js 24，依赖镜像见 tools/mirrors.sh 或 tools/mirrors.ps1。Windows 需 PowerShell 7 和 WiX 3，Linux 需 GTK 3、WebKitGTK 4.1 与托盘依赖，macOS 和 iOS 需 Xcode。Android 需 JDK 与 Android SDK。按当前平台选择目标。

~~~sh
node --test installer/client/release.test.mjs tests/delta.mjs
node installer/clients.mjs --targets desktop,pwa,ios-source
~~~

桌面入口在 apps/desktop，移动端原生工程在 apps/android 与 apps/ios，界面在 frontend/src，增量同步在 frontend/src/client/delta.ts。首次同步获取快照，随后只发送变更记录，版本失效后重新合并。清单和附件请勿提交至仓库。

GitHub Actions 在 main、codex/release/desktop 和拉取请求上验证打包。普通打包步骤不使用官网发布凭据。下载与更新请使用经签名和审核的官网发布包。

使用本地 Cloud 测试程序检查 Windows、Chromium 和 WebKit 的同步与离线行为，步骤见[跨端验收](tests/跨端验收.md)。

## 开发流程

从最新的 main 创建短期分支，使用 `codex/feat/功能名` 或 `codex/fix/修复名`。采用中文约定式提交，在拉取请求中说明变更、验证结果和发布影响。通过检查后合并，打包分支 `codex/release/desktop` 只同步已验证的提交。不要直接在主分支开发。

打包会核对各平台文件及 SHA-256 摘要。macOS 构建机解压交付的 Xcode 工程，使用 iOS 设备 SDK 编译 arm64 应用。此检查不需要证书。IPA 导出另需 Apple 团队、证书与描述文件。

## PC 安装包与官网草稿

1. 在 app 仓库配置 Actions Secrets。BEAR_PUBLIC_URL 是独立 Cloud 的 HTTPS 根地址，最终会内置到应用中，不能包含凭据。BEAR_CLI_KEY 使用官网生成的全部平台、仅草稿令牌。桌面签名种子仅由受信任的签名环境持有。
2. 检查 frontend/package.json、锁文件、macOS Info.plist、installer/clients.json 的构建号和 installer/pc-notes.yaml 中的版本。三个平台共用一个版本号，在各自的 title、changes、compatibility 中分别写明本平台的更新和兼容性，features 可复用通用功能清单。经测试后将本次提交同步至 `codex/release/desktop`。该分支自动构建 Windows x64、macOS arm64 和 Linux x64，检查 Cloud 和安装包摘要。等待同一次构建全部成功。
3. 在审核过的源码目录用 Python 3.10 以上运行以下命令。先加载 tools/mirrors.sh 或 tools/mirrors.ps1，再通过可信的本机凭据管理器向 GH_TOKEN 提供 GitHub Actions 只读令牌。CLI 从官网仓库的 cmd/bearlist 编译。Windows 下可使用对应的 exe。签名种子放在仓库之外。

~~~sh
go build -o build/sign-update ./tools/release
python3 installer/pc_release.py sign --run "$RUN_ID" --commit "$APP_SHA" --signer build/sign-update --key "$SIGNING_KEY_PATH" --out "build/pc-$RUN_ID" --cli "$CLI_PATH"
~~~

脚本核对仓库、分支、提交、工作流、归档摘要、平台、版本、构建号和服务地址。可使用 --cache 指向提前下载的三份 GitHub 原始 ZIP，文件名采用各自的产物名加 .zip。脚本将生成三个安装包、更新签名和合并清单，通过官网 CLI 预检后才会写入 installer/pc-draft.json。该请求只包含公开的构建编号、提交号和签名清单。

4. 在 `codex/release/pc-drafts` 合入已审核的发布工具和版本说明，提交生成的 installer/pc-draft.json 并推送。此分支更新该文件或 pc-draft.yml 都会触发草稿任务。工作流从指定构建重新下载产物，使用固定版本的官网 CLI 校验并以 --draft 分片上传到官网。构建机只向官网提交安装包，拒绝外部上传地址和重定向。仅最后的上传步骤使用 BEAR_CLI_KEY。上传后自动查询任务状态。如果所有平台已显示「官网已接收」，但最后提交中断，可在一小时内给 installer/pc-draft.json 增加 resume 字段，值为官网任务号，推送后只核对并续交原任务。若尚未传完或已过期，请去掉该字段重新上传。新一轮签名会生成不含 resume 的请求。发版人核对平台、版本和兼容性后，在官网后台一次确认整批上线。不要把安装包或密钥提交到 Git。

## 会员权限

时间线、数据统计、共享协作、AI 助手和第三方关联默认需要 VIP，以服务端返回的权限为准。语音转写和 AI 提单使用 AI 助手权限。会员到期后，已有协作清单和任务可查阅，已导入的日历事件与 AI 创建的任务继续保留。桌面端使用第三方服务前只向账号服务查询权限，模型密钥及音频不随权限请求上传。
