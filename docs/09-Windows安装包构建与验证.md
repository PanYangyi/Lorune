# 09 · Windows x64 NSIS 安装包构建与验证

> 日期：2026-12-24。对应版本：lorune v0.2.0。范围：在 Windows 11 x64 上为当前工作树（包含 [08-白底黑字标识与侧栏落位](08-白底黑字标识与侧栏落位.md) 的全部改动）构建 NSIS 安装包，并完成静默安装、安装版启动与静默卸载验证。
>
> 本轮只新增构建/验证记录与发布物，不改功能源码；不包含 macOS 重打包、Linux、Windows 10/ARM64、代码签名或公证。
>
> **2026-12-24 晚些时候追加**：本文的 5.67 MiB 构建与静默卸载记录是较早版本；随后四项编辑体验修复完成后，安装包已重建为 **5.89 MiB（SHA-256 `bd488001…89085f`）**，并在 `D:\软件安装\安装目录\lorune` 做覆盖安装、默认阅读态与写作态显示 smoke。最新记录见 [10-编辑体验与模型列表修复.md](10-编辑体验与模型列表修复.md)，校验和以 `releases/SHA256SUMS` 为准。
>
> **2026-12-24 晚些时候**：可调面板、胶囊标签与彩色语法高亮完成后安装包重建为 5.90 MiB（6,185,438 字节，SHA-256 `35d0ff5bbdd239655b2857799024052e0c7022f35a09f8f0ef998f75560c4bbe`），见 [11-可调面板与彩色语法高亮.md](11-可调面板与彩色语法高亮.md)。
>
> **2026-12-24 最终**：阅读版心留白优化后再次重打包并覆盖安装，最新为 **5.90 MiB（6,183,905 字节，SHA-256 `791faa44402f85d2acc5793bf7826b3a2552892d4b56e53514c215cbcd051345`）**；见 [12-阅读版心留白优化.md](12-阅读版心留白优化.md)，校验和以 `releases/SHA256SUMS` 为准。
>
> **2026-12-24 最终（标题栏版）**：Windows 原生标题栏随主题同步后再次重打包并静默覆盖安装，最新为 **5.90 MiB（6,182,832 字节，SHA-256 `b34f92f6bcdd146004d5ee87828e12a229327f48617067e6f1112db5c26964ef`，安装版 exe SHA-256 `1b74f0fad4aba73c057f578b161430348f823cd87232cc3a4bc5ff141b807c4e`）**；CUA 窗口截图确认安装版浅色原生标题栏为白色。见 [13-原生标题栏随主题变白.md](13-原生标题栏随主题变白.md)，校验和以 `releases/SHA256SUMS` 为准；本文 5.67 MiB / 9b972f… 是首版历史构建。
>
> **2026-12-27 最终（.md 默认打开）**：加入启动参数/单实例与 `.md` 默认关联后再次重打包并静默覆盖安装，最新为 **5.90 MiB（6,185,897 字节，SHA-256 `c61e73f9dbb87bbc47c1e9b30c989d45e3976678d01ab29178827052e4c0abb9`，安装版 exe SHA-256 `d6a41d76ceb95ec0e8168154a4a7fbe68c295cb6d11c75f7360e0b3d94595a03`）**；完成默认关联冷启动、已开着单实例再开第二篇 md 与 DSH `lorune（默认）` 菜单验证。见 [14-Windows默认打开md为lorune.md](14-Windows默认打开md为lorune.md)，校验和以 `releases/SHA256SUMS` 为准。

## 1. 产物与校验和

| 文件 | 大小 | SHA-256 |
| --- | ---: | --- |
| [`releases/lorune-0.2.0-windows-x64-setup.exe`](../releases/lorune-0.2.0-windows-x64-setup.exe) | **5,949,362 字节（5.67 MiB）** | `9b972fe98e0ea44e2fa9fa6b62675a3dbba4650a7ce157bcb6cae86386a07daf` |
| [`src-tauri/target/release/lorune.exe`](../src-tauri/target/release/lorune.exe)（未跟踪的构建输出） | 15,973,376 字节 | `18337150e3e852505c17d104cf67957c1f2f27d37e49255451bf9c1d8d11ed8b` |

- 安装包文件名使用小写连字符，与既有的 `lorune-0.2.0-macos-arm64.zip` 命名一致；它来自本次 `tauri build` 输出的 `src-tauri/target/release/bundle/nsis/lorune_0.2.0_x64-setup.exe`，字节完全一致。
- 校验和已追加到 [`releases/SHA256SUMS`](../releases/SHA256SUMS)。
- 安装包与主程序版本信息均为 `ProductName=lorune`、`ProductVersion=0.2.0`、`FileVersion=0.2.0`；**签名状态为 NotSigned**。
- 原始记录：[`benchmarks/windows-release-build-20261224.txt`](../benchmarks/windows-release-build-20261224.txt)、[`benchmarks/windows-release-install-smoke-20261224.txt`](../benchmarks/windows-release-install-smoke-20261224.txt)、安装版欢迎页截图 [`benchmarks/native-windows-release-installed-20261224.webp`](../benchmarks/native-windows-release-installed-20261224.webp)。

## 2. 构建环境与命令

| 项目 | 值 |
| --- | --- |
| 系统 | Windows 11 10.0.26300（26H2），x64 |
| Node.js / npm | v24.18.0 / 11.16.0 |
| Rust / Cargo | 1.100.1 / 1.100.1（`x86_64-pc-windows-msvc`） |
| Tauri CLI / crate | 2.13.1 / 2.13.1 |
| 前端构建 | Vite 8.4.4，1,617 个模块 |
| 打包工具 | NSIS 3.13、nsis_tauri_utils 0.6.1（Tauri 下载并校验哈希） |
| 系统依赖 | WebView2 Runtime 159.0.4402.78；VS Build Tools 2022（MSVC 14.44.35207）+ Windows SDK 10.0.26100.0 |

```powershell
# 当前 shell 未继承 cargo PATH 时先补上（本次安装 Rust 后新开的进程）
$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"

# 本机直连 GitHub 下载 NSIS 工具超时；仅下载走镜像，不改变源码/依赖内容
$env:TAURI_BUNDLER_TOOLS_GITHUB_MIRROR_TEMPLATE = 'https://gh-proxy.com/https://github.com/<owner>/<repo>/releases/download/<version>/<asset>'

npm run tauri -- build --bundles nsis --no-sign
```

- `npm run tauri -- build --bundles nsis --no-sign` 会自动先跑 `npm run build`。本次最终构建：Vite 生产构建 **1.06 s**；Rust `release` 编译 **40.55 s**；安装包输出 **5.67 MiB**，退出码 0。
- 第一次尝试时 Rust release 已编译成功（3 分 01 秒），但 Tauri 从 `github.com/tauri-apps/...` 下载 NSIS 工具超时。随后通过上表的 `TAURI_BUNDLER_TOOLS_GITHUB_MIRROR_TEMPLATE` 走 `gh-proxy.com` 镜像下载 `nsis-3.13.zip` 与 `nsis_tauri_utils-v0.6.1.zip`，由 Tauri 校验哈希后完成打包。镜像只影响构建工具下载；若网络可直连 GitHub，可省略该环境变量。完整输出见构建日志。
- 构建产物在 `src-tauri/target/`（已被 `.gitignore` 忽略）；只有 `releases/lorune-0.2.0-windows-x64-setup.exe` 进入版本库与发布目录。

## 3. 安装、启动与卸载验证

全部在当前 Windows 11 x64 真机执行；详细原始记录见 [`benchmarks/windows-release-install-smoke-20261224.txt`](../benchmarks/windows-release-install-smoke-20261224.txt)。

| 步骤 | 结果 |
| --- | --- |
| 静默安装 | `Start-Process <installer> -ArgumentList '/S' -Wait` → 退出码 0，耗时约 **2.5 s**。安装目录 `C:\Users\13757\AppData\Local\lorune`：`lorune.exe` 15,973,376 字节、`uninstall.exe` 80,961 字节 |
| 安装副作用 | 当前用户（HKCU）卸载项：`DisplayName=lorune`、`DisplayVersion=0.2.0`、`InstallLocation=C:\Users\13757\AppData\Local\lorune`；创建开始菜单 `…\Start Menu\Programs\lorune.lnk` 与桌面 `lorune.lnk` |
| 启动安装版 | 运行 `%LOCALAPPDATA%\lorune\lorune.exe`（PID 14012）；窗口标题 `lorune`，`Responding=True`，CUA 窗口边界 2644×1780（x=225, y=9） |
| 窗口内容 | CUA 截图与无障碍树确认：深色欢迎页、侧栏顶部 36px 白底「月点 L.」+ `lorune`、顶栏工具与「打开文件夹」都在；无障碍树含「收起文件栏」「工作区」「开始写作」等。截图见 [`benchmarks/native-windows-release-installed-20261224.webp`](../benchmarks/native-windows-release-installed-20261224.webp) |
| 关闭窗口 | 通过 UI Automation `Window.Close` 关闭；窗口列表为空、进程退出 |
| 静默卸载 | 运行 `%LOCALAPPDATA%\lorune\uninstall.exe /S` → 退出码 0，耗时约 **2.4 s**；等待 1.2 s 后核对：安装目录不存在、开始菜单快捷方式不存在、桌面快捷方式不存在、HKCU 卸载项无 lorune、无 lorune 进程 |

说明：

- 安装版启动时显示深色主题，是因为这台机器此前使用同一个 identifier（`com.lorune.editor`）的 `tauri dev` 已保存深色偏好；不是安装包强制了深色。
- 本次验证使用静默参数与无障碍触发，只检查了欢迎页窗口、品牌侧栏与窗口关闭，没有点击安装向导界面，也没有在安装版里自动化打开/编辑/保存文件或走 AI 流程。
- 安装版 `lorune.exe` 的 SHA-256 与 `target/release` 的 exe 不同（安装后仍能正常启动）；发布物校验以第 1 节的安装包哈希为准。

## 4. 与既有验证的关系

- 安装包由 2026-12-24 已完成 [08](08-白底黑字标识与侧栏落位.md) 改动的工作树构建，包含「月点 L.」白底黑字图标、侧栏品牌位、折叠态顶栏品牌、图标全套更新与 11 张截图对应的界面。
- 同一天此前执行的检查仍然有效：`npm run check` 0 errors / 0 warnings；Vitest 5 个文件、47 项通过；Windows `cargo test --locked` 28 项通过（1 项 `#[cfg(unix)]` 测试未编译）；`cargo fmt --check` 通过；文件管理 E2E 7 条通过；界面截图 QA 11 个场景、控制台 0 错误。详见 08。
- 本轮打包过程中的 Vite 生产构建通过（1,617 个模块、1.06 s），并有 Tauri release 编译与 NSIS 打包成功的记录；构建后没有改动功能源码。
- 尚未重新执行的检查：`cargo clippy --all-targets -- -D warnings`（本轮未重跑）、真实 AI Key 联调、原生窗口内完整流程自动化、Windows 内存/启动耗时采样。

## 5. 边界与未验证项

- **未签名、未公证**：这是本地开发发布物；在别的电脑上运行可能触发 Windows SmartScreen/UAC 提示。没有代码签名证书、没有 MSI、没有自动更新。
- **只验证了 Windows 11 x64**：未在 Windows 10、Windows on ARM、Linux 上测试；没有 ARM64/Linux 安装包。
- **安装/卸载只做了静默路径**：未验证交互式安装向导、覆盖升级、保留/清理用户配置、依赖缺失（WebView2）场景；卸载清理只核对了安装目录、开始菜单/桌面快捷方式与 HKCU 卸载项，未逐项核对 WebView2 用户数据目录。
- **macOS 包仍是 2026-12-23 的旧品牌版本**（`releases/lorune-0.2.0-macos-arm64.zip`，未包含 2026-12-24 的白底黑字标识与侧栏落位）；本轮没有在 macOS 上重新打包。
- 公开分发前仍需：代码签名/公证、真实 AI 服务联调、原生完整流程与首帧/内存采样、依赖审计与许可证清单等。

## 6. 复现与核对

```powershell
# 1) 构建设置与构建命令见第 2 节；成功后把安装包复制进 releases
Copy-Item .\src-tauri\target\release\bundle\nsis\lorune_0.2.0_x64-setup.exe `
          .\releases\lorune-0.2.0-windows-x64-setup.exe -Force
Get-FileHash .\releases\lorune-0.2.0-windows-x64-setup.exe -Algorithm SHA256

# 2) 静默安装 / 启动 / 静默卸载
Start-Process .\releases\lorune-0.2.0-windows-x64-setup.exe -ArgumentList '/S' -Wait
Start-Process "$env:LOCALAPPDATA\lorune\lorune.exe"
# 关闭窗口后：
Start-Process "$env:LOCALAPPDATA\lorune\uninstall.exe" -ArgumentList '/S' -Wait

# 3) 核对卸载清理
Test-Path "$env:LOCALAPPDATA\lorune"
Test-Path "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\lorune.lnk"
Test-Path "$env:USERPROFILE\Desktop\lorune.lnk"
Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' |
  Where-Object { $_.DisplayName -match 'lorune' }
```

预期安装包 SHA-256 应为 `9b972fe98e0ea44e2fa9fa6b62675a3dbba4650a7ce157bcb6cae86386a07daf`；完整执行记录与边界见 [`benchmarks/windows-release-install-smoke-20261224.txt`](../benchmarks/windows-release-install-smoke-20261224.txt)。
