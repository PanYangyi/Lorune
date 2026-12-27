# lorune v0.2.0 本地构建

本目录包含两份**未签名**的本地构建，均为 v0.2.0，但构建日期与界面版本不同（Windows 包最新更新于 2026-12-27）：

- **Windows x64（2026-12-27，最终版）**：`lorune-0.2.0-windows-x64-setup.exe`，NSIS 安装包，**5.90 MiB**（6,185,897 字节，SHA-256 `c61e73f9dbb87bbc47c1e9b30c989d45e3976678d01ab29178827052e4c0abb9`，见 `SHA256SUMS`）。包含 [08 白底黑字标识与侧栏落位](../docs/08-白底黑字标识与侧栏落位.md)、[10 编辑体验与模型列表修复](../docs/10-编辑体验与模型列表修复.md)、[11 可调面板与彩色语法高亮](../docs/11-可调面板与彩色语法高亮.md)、[12 阅读版心留白优化](../docs/12-阅读版心留白优化.md)、[13 原生标题栏随主题变白](../docs/13-原生标题栏随主题变白.md) 与 [14 Windows 默认用 lorune 打开 Markdown](../docs/14-Windows默认打开md为lorune.md) 的全部改动：写作态空白修复、Markdown 默认阅读态、代码高亮/折叠/格式化、远程图片、AI 模型列表、文件栏/AI 助手拖宽、胶囊标签、多语言彩色语法高亮、阅读版心加宽、原生标题栏随主题变白（浅色白 / 深色深）以及以启动参数/单实例方式打开 `.md`。最终版已在 Windows 11 x64 上完成：静默覆盖安装 → 无 lorune 进程时通过 `.md` 默认关联冷启动并打开 13 文档 → 已开着再打开 12 文档（PID 不变、新增第三标签）→ DSH 文件卡片菜单显示 `lorune（默认）` 与 `Microsoft Edge` → 点「用 lorune 打开」切回 13 标签（同一 PID）。上一版（6,183,905 字节，`791faa…` 等）的 1920 宽版心/留白与标题栏验证见 [12](../docs/12-阅读版心留白优化.md)、[13](../docs/13-原生标题栏随主题变白.md)；旧版静默卸载验证见 [09](../docs/09-Windows安装包构建与验证.md)，本轮未重测卸载。
- **macOS arm64（2026-12-23，旧标识版）**：`lorune-0.2.0-macos-arm64.zip`（**7.10 MiB**，7,449,239 字节；校验和见 `SHA256SUMS`）是推荐用于本机试用的压缩包；`macos-arm64/lorune.app` 是未压缩的应用包（17.05 MiB）。**该包尚未包含 2026-12-24 的白底黑字标识与侧栏落位**；若需要新界面，请在 macOS 上从当前源码重新构建。

## 使用 Windows 安装包

1. 在 Windows x64 上运行 `lorune-0.2.0-windows-x64-setup.exe`（本次验证使用 `/S` 静默安装，退出码 0；未点击交互式安装向导）。
2. 默认按当前用户安装到 `%LOCALAPPDATA%\lorune`，并在开始菜单与桌面创建 `lorune.lnk`；若之前安装时选过目录，会沿用上次位置（本轮在 `D:\软件安装\安装目录\lorune` 覆盖安装）。无需管理员；运行需要系统的 Edge WebView2 Runtime（本机为 159.0.4402.78）。
3. 启动：开始菜单/桌面快捷方式，或 `%LOCALAPPDATA%\lorune\lorune.exe`。卸载：设置 → 应用 → lorune，或运行 `%LOCALAPPDATA%\lorune\uninstall.exe`。已验证 `/S` 静默卸载并清理安装目录、快捷方式与 HKCU 卸载项。
4. 安装包**未签名**；其他机器可能触发 SmartScreen/UAC 提示。没有 MSI 或自动更新。
5. 原始记录与边界见 [`benchmarks/windows-release-build-20261227-openfile.txt`](../benchmarks/windows-release-build-20261227-openfile.txt)、[`benchmarks/native-20261227-openfile-report.json`](../benchmarks/native-20261227-openfile-report.json)、[`benchmarks/dsh-20261227-openwith-default-lorune.webp`](../benchmarks/dsh-20261227-openwith-default-lorune.webp)、[`benchmarks/native-20261227-openfile-dsh-click-13.webp`](../benchmarks/native-20261227-openfile-dsh-click-13.webp)、[`benchmarks/native-20261227-openfile-installed-13.webp`](../benchmarks/native-20261227-openfile-installed-13.webp)、[`benchmarks/native-20261227-openfile-second-instance-12.webp`](../benchmarks/native-20261227-openfile-second-instance-12.webp) 和 [14](../docs/14-Windows默认打开md为lorune.md)；上一轮标题栏记录见 [`benchmarks/windows-release-build-20261224-titlebar.txt`](../benchmarks/windows-release-build-20261224-titlebar.txt)、[`benchmarks/native-20261224-titlebar-installed-light.webp`](../benchmarks/native-20261224-titlebar-installed-light.webp) 和 [13](../docs/13-原生标题栏随主题变白.md)；更早的留白/交互/安装/卸载记录见 [`benchmarks/windows-release-build-20261224-reading-width.txt`](../benchmarks/windows-release-build-20261224-reading-width.txt)、[`benchmarks/windows-release-install-smoke-20261224.txt`](../benchmarks/windows-release-install-smoke-20261224.txt)、[12](../docs/12-阅读版心留白优化.md)、[11](../docs/11-可调面板与彩色语法高亮.md) 与 [09](../docs/09-Windows安装包构建与验证.md)。
6. **`.md` 默认程序**：本轮已把当前 Windows 用户的 `.md` 关联设为 `Lorune.Markdown`（`UserChoiceLatest`），DSH 文件卡片因此默认 `用 lorune 打开`、`Microsoft Edge` 仍列在「更多打开方式」第二项。这是系统级设置，不只影响 DSH；备份、回退到 Edge 以及卸载后的清理见 [14](../docs/14-Windows默认打开md为lorune.md) 与 `D:\pyy\个人项目\lorune\dsh-md-default\README.md`。安装包本身不会写入这项关联，卸载器也不会自动清理它。

## 打开方式（macOS）

1. 解压 **整个** `.app`，不要只拖出里面的可执行文件。zip 可用系统“归档实用工具”或 `ditto -x -k` 解压。
2. 首次打开若被 Gatekeeper 拦截：在 Finder 中右键应用 →「打开」，再确认；或到「系统设置 → 隐私与安全性」中选择仍要打开。
3. 打开后点击「打开文件夹」可一次选择多个目录；也可以继续用侧栏的「添加文件夹」把它们加进来。例如同时选中 `examples/示例工作区` 和 `examples/资料库`：两棵树会按组同时显示，不需要切换工作区。
4. 打开《高级排版.md》并切到阅读视图，可查看 KaTeX 公式、脚注、本地图片和 Mermaid 流程图。文件树支持新建文件夹、重命名、跨工作区移动和移入系统废纸篓；系统文件监听会在其他程序修改文件后刷新树与当前文档。

## 重要限制

- **平台与签名**：macOS 包仅支持 Apple Silicon（macOS arm64），2026-12-23 在本机 macOS 26.2 构造，未在旧版 macOS、Intel Mac 验证；Windows 包仅 Windows x64，2026-12-27 只在 Windows 11 26H2 x64 上验证，未在 Windows 10 或 Windows on ARM 验证。没有 Linux 安装包。两版均**未签名、未公证**，是本地开发发布物，不是面向公开分发的正式版本。
- **Windows 安装包边界**：最终版已完成静默覆盖安装、`.md` 默认关联冷启动（打开 13 文档）、已开着时再打开 12 文档（PID 不变），以及 DSH 菜单显示 `lorune（默认）`；上一版完成原生标题栏浅色/深色切换与白标题栏验证；更早完成 1320×860 与 1920×1009 版心留白 CDP 量测、SQL 彩色代码、胶囊标签、拖宽并重载保持/恢复与默认阅读。没有点击交互式安装向导，也没有在安装版里自动化编辑/保存文件或走真实 AI 流程，亦未做 Windows 内存/启动采样，未重测新版卸载。`.md` 关联是本机当前用户系统级设置，安装包不写关联；关联的备份/回退见 [14](../docs/14-Windows默认打开md为lorune.md)。SmartScreen 可能提示。详见 [14](../docs/14-Windows默认打开md为lorune.md)、[13](../docs/13-原生标题栏随主题变白.md)、[12](../docs/12-阅读版心留白优化.md) 与 [11](../docs/11-可调面板与彩色语法高亮.md)。
- **macOS 包是旧标识版**：`lorune-0.2.0-macos-arm64.zip` 为 2026-12-23 品牌统一版，未包含 2026-12-24 的白底黑字标识与侧栏落位；新标识的 macOS 包需在 macOS 上重打。
- 没有真实 AI 服务 Key 联调记录。AI 设置、流式协议和“先 diff 后应用”流程已实现；Rust 已用本机回环 HTTP 验证 OpenAI/Anthropic 基本协议，前端有 27 项提案规则/审批状态测试，但首次使用请以你的服务商实际返回为准。详见 `docs/04-AI链路验证与安全说明.md`。
- 没有在原生窗口内完成自动点击验证。`design/screenshots/` 的截图与文件管理 E2E 来自镜像前端 + 模拟命令层的浏览器 QA；macOS 发布应用只做了进程级启动 smoke，Windows 安装版另做了欢迎页窗口、品牌侧栏与安装/卸载 smoke（见 09）。Rust 命令层另有真实文件系统与 Tauri IPC 分发测试。
- 内存口径：2026-12-23 品牌统一版 macOS release 空载 5 秒单次采样，主进程与 3 个 WebKit 辅助进程 RSS 合计约 **208.0 MiB**（未去重共享页，不是首帧时间；主进程 95 ms 可见，首个 WebKit helper 331 ms 可见）；此前四次为 237.7 / 250.4 / 205.8 / 203.7 MiB。系统 WebView 是内存主要来源；若需要 100 MiB 以内的超轻量编辑器，这个技术路线的实际占用不达标。Windows 未做同类采样。详见 `docs/03-质量验证与性能报告.md`。
- 自动化验证状态（2026-12-27 最终）：前端 **60 项**测试（7 个文件）、Windows `cargo test` **28 项**通过（1 项 Unix-only 未编译；macOS 29 项为 2026-12-23 结果）、`svelte-check` 0 errors / 0 warnings、`cargo fmt --check` 与 `cargo clippy --all-targets -- -D warnings` 通过；**16 张**界面截图见 `design/screenshots/`（12-27 无样式改动，未重拍），文件管理 Playwright E2E 7 条检查通过（0 页面错误；12-27 未重跑）。Windows 安装版完成了默认关联冷启动、单实例再开 12 文档、DSH 菜单 `lorune（默认）` 的 smoke；更早完成拖宽/胶囊标签/彩色代码/Markdown 默认阅读/原生标题栏。它们仍不是原生窗口完整交互自动化。品牌统一细节见 `docs/07-品牌统一为lorune.md`，白底黑字标识见 `docs/08-白底黑字标识与侧栏落位.md`，编辑体验修复见 `docs/10-编辑体验与模型列表修复.md`，可调面板/彩色高亮见 `docs/11-可调面板与彩色语法高亮.md`，阅读留白优化见 `docs/12-阅读版心留白优化.md`，原生标题栏同步见 `docs/13-原生标题栏随主题变白.md`，`.md` 默认关联见 `docs/14-Windows默认打开md为lorune.md`。

## 从源码验证与重建

```bash
npm install
npm run check && npm test
(cd src-tauri && cargo test)
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings)

# macOS arm64 应用包（需 macOS + Xcode Command Line Tools）
npm run tauri build -- --bundles app --no-sign

# 浏览器 UI QA（需要先 npm run preview -- --host 127.0.0.1 --port 4173）
node scripts/capture_ui.mjs
node scripts/test_file_management_ui.mjs
```

Windows x64 的 NSIS 安装包（需 Windows、Rust、VS Build Tools 2022 与 WebView2 Runtime）：

```powershell
# 若直连 GitHub 下载 NSIS 工具失败，可只给下载加镜像（本次使用；Tauri 会校验哈希）
$env:TAURI_BUNDLER_TOOLS_GITHUB_MIRROR_TEMPLATE = 'https://gh-proxy.com/https://github.com/<owner>/<repo>/releases/download/<version>/<asset>'
npm run tauri -- build --bundles nsis --no-sign
# 产物：src-tauri\target\release\bundle\nsis\lorune_0.2.0_x64-setup.exe
```

完整的测试、构建日志、前端体积和进程 smoke 原始记录在仓库根目录的 `benchmarks/`；验证报告在 `docs/03-质量验证与性能报告.md`，品牌统一说明见 `docs/07-品牌统一为lorune.md`，白底黑字标识见 `docs/08-白底黑字标识与侧栏落位.md`，最新 `.md` 默认关联与 Windows 包说明见 `docs/14-Windows默认打开md为lorune.md`，原生标题栏见 `docs/13-原生标题栏随主题变白.md`，更早的阅读版心留白/编辑体验/安装包说明见 `docs/12-阅读版心留白优化.md`、`docs/10-编辑体验与模型列表修复.md`、`docs/09-Windows安装包构建与验证.md`。
