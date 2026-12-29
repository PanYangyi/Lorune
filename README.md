# lorune

**本地优先的 Markdown 与纯文本编辑器，为安静、专注的写作而设计。**

![lorune 写作视图：黑白界面，同时展示多个本地文件夹](design/screenshots/01-writing-light.png)

![version](https://img.shields.io/badge/version-0.2.0-111111?style=flat-square)
![platform](https://img.shields.io/badge/platform-macOS%20arm64%20%7C%20Windows%20x64-555555?style=flat-square)
![desktop](https://img.shields.io/badge/Tauri-2-333333?style=flat-square)
![frontend](https://img.shields.io/badge/Svelte-5-333333?style=flat-square)
![backend](https://img.shields.io/badge/Rust-stable-333333?style=flat-square)

lorune 直接打开你已有的本地文件夹，而不是把内容导入另一个资料库。Markdown、JSON、TXT 以及常见配置和源码文件保持原始形式，保存即写回磁盘；没有账号、遥测或后台云同步。界面以黑白灰为主，围绕写作、阅读和必要的文件整理展开；AI 是可选功能，不配置也不影响完整使用。

## 功能

### 多文件夹工作区

- 一次添加多个本地文件夹，侧栏按根目录分组**同时展示全部文件树**，无需反复切换工作区。
- 支持嵌套根目录、独立折叠、刷新和移除；移除只影响工作区列表，不删除磁盘文件。
- 新建文件时可选择保存位置；文件归属取包含该文件的最深根目录。
- 自动记住上次打开的全部文件夹与文档，下次启动回到原地。
- 左侧文件栏与右侧 AI 助手支持拖动边界调整宽度（默认 252 / 360 px；范围 200–480 / 300–560 px，正文至少保留 360 px）；也支持 `←/→` 微调、`Home` 或双击恢复默认，宽度随偏好持久化。
- 全局搜索在所有根目录中一起筛选。
- 单文件上限 2 MB，最多 5,000 个条目、12 层目录；超限会明确提示或标记，不截断内容。

### 写作与阅读

- **写作视图**：CodeMirror 6，Markdown/JSON 与 30 多种代码文件的**彩色语法高亮**（关键词、字符串、数字、注释、类型/函数等按语言区分）；代码文件可按行号旁的 `▾/▸` 折叠代码块；撤销/重做、查找替换、当前行高亮。
- **阅读视图**：markdown-it + highlight.js + DOMPurify，支持标题、列表、表格、引用、代码块、任务列表、脚注、KaTeX 数学公式与 Mermaid 图表。图片与 Mermaid 图均可**点击进入独立灯箱**：10%–400% 缩放、按钮/滚轮/键盘、拖动平移、适应窗口与 100%、`Esc`/遮罩/关闭按钮关闭；长 Mermaid 图在正文中按原始宽度横向滚动，不再被压缩。
- **图片**：本地相对路径图片经工作区围栏按需读取（PNG、JPEG、GIF、WebP、AVIF、BMP、ICO、SVG，单张不超过 25 MB）；`http(s)`、协议相对 URL 与 `data:image` 图片直接渲染（`no-referrer`、懒加载）。仅支持 Markdown 图片语法，原始 HTML 仍不渲染。
- **默认阅读态**：打开已有 Markdown 文档、切换标签或启动恢复时默认进入阅读视图；新建 Markdown 文件后进入写作视图；非 Markdown 文件直接进入写作视图，顶栏「写作 / 阅读」与 `⌘/Ctrl+E` 随时切换。
- 顶部文件标签为胶囊样式（选中反色、无下划线，可关闭或新建）；文本、按钮与正文仍保持黑白灰，只有代码 token 使用语义色。
- 浅色、深色、跟随系统三套主题；可调正文字号（14–24 px）与正文宽度。
- 专注模式可隐藏文件栏、标签栏和状态栏，只保留文档与轻量退出入口。
- 一键整理：JSON（2 空格缩进）；Markdown 与 JS/TS/JSX/TSX/CSS/SCSS/Less/HTML/Vue 使用 Prettier；SQL 使用 sql-formatter（MySQL 方言）——均按需加载。其它代码语言可高亮与折叠，暂不自动格式化。
- 停止输入 800 ms 后自动保存，也可随时使用 `⌘/Ctrl+S` 手动保存。
- 外部链接仅允许 `http`、`https`、`mailto`，由系统浏览器打开；原始 HTML 不会渲染。远程图片按用户要求直接加载，请只打开可信文档。

### 文件管理与安全

- **文件管理**：新建文件/文件夹、重命名、跨工作区移动（菜单或拖放）、移入系统废纸篓；打开中的标签在重命名或移动后保留正文、标签与保存目标。
- **系统文件监听**：Rust `notify` + 220 ms 去抖，变化后自动刷新文件树；外部改动会刷新干净的文档，有本地修改时进入冲突流程。15 秒轻量轮询与窗口聚焦检查作为兜底。
- **路径围栏**：所有读写路径都必须属于已打开的工作区，拒绝通过 `..`、绝对路径或符号链接访问工作区之外的文件。
- **可靠保存**：保存时携带上次读取的 SHA-256 修订号；若磁盘内容已被其他程序改动，不会覆盖，而是让用户选择重新载入、保留本机内容或暂缓处理。写入采用同目录临时文件加原子替换。
- **删除可恢复**：文件移入系统废纸篓，不提供永久删除命令。
- 关闭窗口前先尝试保存未保存内容；保存失败或存在冲突时不会静默退出。

### 可选 AI 助手

- 支持 DeepSeek、OpenAI、Anthropic Claude、Ollama 本地模型及自定义 OpenAI 兼容端点；不配置 API Key 时不影响编辑器其他功能。
- 设置 → AI 服务可通过「获取模型」/「测试连接」取得并展示**可见的模型列表**，点击即可选用；AI 助手面板也有模型下拉，切换后立即保存；仍可手动填写模型 ID。
- API Key 保存在操作系统钥匙串（macOS Keychain、Windows Credential Manager、Linux Secret Service），不会写入项目文件或 `localStorage`，界面也只显示“已配置”。
- Rust 后端直接向用户配置的端点发起流式请求，支持 OpenAI 与 Anthropic 两种协议，不经过 lorune 的中转服务器。
- 改稿模式中，模型只能通过 `propose_edits` 工具提出修改；每条修改先在本地生成 diff，用户确认后才写入编辑缓冲区，并可一次撤销。问答模式不提供写工具。
- 对话按文档保存在应用数据目录，可一键清除，不写入工作区。

## 界面预览

| 阅读视图 · 深色 | 高级排版：公式、脚注、本地图片 |
| :---: | :---: |
| ![深色阅读视图](design/screenshots/04-reading-dark.png) | ![高级排版](design/screenshots/07-advanced-light.png) |

全部 19 张截图位于 [`design/screenshots/`](design/screenshots/)：欢迎页、写作/阅读、设置、AI 助手、新建文件、多根工作区、Mermaid、高级排版、侧栏折叠态、专注态、深色写作态、TypeScript 与 Python 代码文件、拖宽后的面板，以及浅色/深色灯箱（`16-lightbox-diagram-light.png`、`17-lightbox-image-light.png`、`18-lightbox-diagram-dark.png`）。截图由 [`scripts/capture_ui.mjs`](scripts/capture_ui.mjs) 对真实前端与模拟 Tauri 命令层生成，是可复现的界面 QA，不代表原生窗口自动化测试结果。

## 技术架构

| 层 | 技术 | 职责 |
| --- | --- | --- |
| 桌面壳 | Tauri 2 + Rust | 原生窗口、文件 IO、事件、系统钥匙串；使用系统 WebView，不捆绑 Chromium |
| 前端 | Svelte 5（runes）+ TypeScript + Vite 8 | 界面、应用状态、懒加载 |
| 编辑器 | CodeMirror 6 | Markdown/JSON/代码文件编辑、语法高亮与代码折叠、查找替换、撤销重做 |
| 阅读与渲染 | markdown-it、highlight.js、DOMPurify、KaTeX、Mermaid | 渲染、高亮、清洗；公式与图表按需加载 |
| 格式化 | JSON 原生实现；Prettier；sql-formatter | Markdown 与代码块格式化、SQL 关键字整理，动态 import |
| 状态与持久化 | Svelte runes；原始文件 + 系统钥匙串 + 少量 `localStorage` | 无数据库、无专有文档格式 |
| AI | Rust `reqwest` + SSE/流式解析 + 工具调用 | 密钥留在后端，模型只能提议修改，用户最终批准 |

```text
Svelte 5 UI（CodeMirror / 阅读视图 / AI 面板 / 设置）
        │  Tauri invoke / events
Rust 后端
  ├─ workspace.rs   路径围栏、原子保存、冲突检测、文件管理、本地图片读取
  ├─ watcher.rs     系统文件监听、去抖、workspace-changed 事件
  └─ ai.rs          协议转换、流式响应、提案工具、钥匙串、对话存档
        │
本地文件系统       操作系统钥匙串       用户配置的模型服务
```

- 文件系统是唯一数据源；偏好、上次工作区与 AI 会话信息仅用于恢复状态。
- 源码位于 [`src/`](src/)，Rust 后端位于 [`src-tauri/src/`](src-tauri/src/)，最小权限清单见 [`src-tauri/capabilities/default.json`](src-tauri/capabilities/default.json)。
- 更完整的产品边界、数据流和性能预算见 [产品架构与技术架构](docs/02-产品与技术架构.md)。

## 快速开始

### 使用 Windows 安装包（2026-12-29 版）

- 下载 [`releases/lorune-0.2.0-windows-x64-setup.exe`](releases/lorune-0.2.0-windows-x64-setup.exe)（**5.90 MiB**，SHA-256 见 `releases/SHA256SUMS`），在 Windows x64 上运行安装（已在 Windows 11 x64 验证）。安装包**未签名**，SmartScreen 可能提示；请在确认来源后选择仍要运行。
- 默认按当前用户安装到 `%LOCALAPPDATA%\lorune` 并创建开始菜单/桌面快捷方式；若之前安装时选过目录，会沿用上次位置（本轮验证目录为 `D:\软件安装\安装目录\lorune`）。卸载可用「设置 → 应用 → lorune」或运行对应目录下的 `uninstall.exe`。运行需要 Edge WebView2 Runtime（多数 Windows 11 已自带）。
- 已完成的验证：2026-12-29 灯箱版让阅读视图里的图片与 Mermaid 图可点击打开独立灯箱，支持放大/缩小、滚轮、适应窗口、100%、拖动平移与 `Esc`/遮罩关闭；并在安装版上以 1920×1009 打开用户长文档 `平台账单导入全链路说明.md` 实测第一张 **3967×500** Mermaid 图（旧版被压到 896.8px）：内联按原始宽度显示，灯箱 100%→125%→159%、拖动后 `scrollLeft` 558.5→738.5、Esc 关闭回阅读态均通过（见 [15-图片与流程图灯箱缩放.md](docs/15-图片与流程图灯箱缩放.md)）。2026-12-27 版支持 `.md` 文件关联启动——Windows 默认关联到 lorune 后，冷启动会把文件参数打开为阅读标签，已开着时由单实例插件转发；在安装版上验证了 `README.md` + `13-原生标题栏随主题变白.md` 冷启动，以及再打开 `12-阅读版心留白优化.md` 时 PID 不变、新增第三标签（见 [14-Windows默认打开md为lorune.md](docs/14-Windows默认打开md为lorune.md)）。2026-12-24 版把 Windows 原生标题栏同步为当前主题（浅色白 / 深色深，见 [13-原生标题栏随主题变白.md](docs/13-原生标题栏随主题变白.md)）；更早收窄左右留白（1920×1009 下正文 1032px、留白 70 / 81px，见 [12-阅读版心留白优化.md](docs/12-阅读版心留白优化.md)），验证了胶囊标签、拖动文件栏/AI 助手宽度（252→342 / 360→420，重载保持，恢复原宽度）与 Python 深浅色截图（见 [11-可调面板与彩色语法高亮.md](docs/11-可调面板与彩色语法高亮.md)）；标识、模型列表、默认阅读态见 [10](docs/10-编辑体验与模型列表修复.md)，侧栏品牌与安装见 [08](docs/08-白底黑字标识与侧栏落位.md)、[09](docs/09-Windows安装包构建与验证.md)。未做交互式安装向导、Windows 10/ARM64 或安装版完整文件流程验证。
- 可选示例：把 [`examples/示例工作区`](examples/示例工作区) 与 [`examples/资料库`](examples/资料库) 一起添加，打开《欢迎回来.md》或《高级排版.md》。

### 使用 macOS 安装包

- 下载 [`releases/lorune-0.2.0-macos-arm64.zip`](releases/lorune-0.2.0-macos-arm64.zip)（7.10 MiB），解压后打开 `lorune.app`。该包是 **2026-12-23 构建**，尚未包含 2026-12-24 的白底黑字标识、侧栏落位及编辑体验修复；新标识版需在 macOS 上重新打包。
- 详细说明与校验和见 [`releases/README.md`](releases/README.md) 和 [`releases/SHA256SUMS`](releases/SHA256SUMS)。
- 该包仅支持 **macOS arm64**、未签名、未公证；若被 Gatekeeper 拦截，可在 Finder 中右键 `lorune.app` →「打开」。
- 可选示例：把 [`examples/示例工作区`](examples/示例工作区) 与 [`examples/资料库`](examples/资料库) 一起添加，打开《欢迎回来.md》或《高级排版.md》。

### 从源码运行

环境要求：

- Node.js 20.19+ 或 22.12+（macOS 上在 Node.js 26.6.0 验证；2026-12-24 在 Windows 11 上用 Node.js 24.18.0、npm 11.16.0 复验）
- Rust stable 与 Cargo
- 对应平台的 [Tauri 2 系统依赖](https://v2.tauri.app/start/prerequisites/)：macOS 需要 Xcode Command Line Tools，Windows 需要 WebView2，Linux 需要 WebKitGTK 等
- 若 `cargo` 不在当前 shell 的 `PATH` 中，macOS/Linux 先执行 `source "$HOME/.cargo/env"`；Windows PowerShell 可把 `%USERPROFILE%\.cargo\bin` 加入 PATH 后重开终端

```bash
npm install
npm run tauri dev             # 启动桌面应用（含前端热更新和 Rust 后端）
npm run tauri build           # 构建当前平台发布包
```

常用检查命令：

```bash
npm run check                 # svelte-check：Svelte + TypeScript 静态检查
npm test                      # Vitest 前端单元测试
npm run build                 # 生产前端构建

(cd src-tauri && cargo check && cargo test)
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings)
```

`npm run dev` 只启动浏览器前端壳，文件读写依赖 Tauri 命令，纯浏览器中不能完成实际工作。端到端界面 QA 使用 Playwright 驱动本机 Chrome，并注入模拟的 Tauri 命令层：

```bash
npm run preview -- --host 127.0.0.1 --port 4173
node scripts/capture_ui.mjs
node scripts/test_file_management_ui.mjs
```

两个脚本默认自动寻找系统 Chrome；找不到时可用 `LORUNE_CHROME_PATH` 或 `CHROME_PATH` 指向 Chrome 可执行文件。

## 验证结果

以下结果合并 **2026-12-23** 的 Apple Silicon Mac / macOS 26.2 全量复验，**2026-12-24**、**2026-12-27** 与 **2026-12-29** 的 Windows 11 增量复验：白底黑字标识与侧栏落位见 [08](docs/08-白底黑字标识与侧栏落位.md)，Windows 安装包见 [09](docs/09-Windows安装包构建与验证.md)，编辑体验与模型列表修复见 [10](docs/10-编辑体验与模型列表修复.md)，可调面板、胶囊标签与彩色语法高亮见 [11](docs/11-可调面板与彩色语法高亮.md)，阅读版心留白优化见 [12](docs/12-阅读版心留白优化.md)，原生标题栏随主题变白见 [13](docs/13-原生标题栏随主题变白.md)，Windows 默认用 lorune 打开 md 见 [14](docs/14-Windows默认打开md为lorune.md)，图片与流程图灯箱见 [15](docs/15-图片与流程图灯箱缩放.md)。未在 2026-12-29 重跑的项目沿用对应日期的结果；完整命令、原始日志与历史口径见 [质量验证与性能报告](docs/03-质量验证与性能报告.md) 与 [`benchmarks/`](benchmarks/)。

| 检查 | 结果 |
| --- | --- |
| Svelte / TypeScript 静态检查 | 0 errors，0 warnings（2026-12-29，Windows） |
| 前端单元测试 | Vitest：**8 个文件、65 项通过**（2026-12-29，Windows；新增 5 项灯箱缩放数学测试） |
| Rust 测试 | macOS：29 项通过（AI 12、workspace 15、watcher 2；2026-12-23）；Windows：28 项通过（1 项 `#[cfg(unix)]` 测试未编译；2026-12-27 重跑） |
| Rust 格式与 Clippy | 2026-12-27 Windows：`cargo fmt --check`、`cargo clippy --all-targets -- -D warnings` 均通过 |
| 前端生产构建 | 通过（**1,740 个模块**，2026-12-29 `tauri build` 内 1.97 s）；仍有懒加载 chunk 超过 500 kB 的 Vite 提示 |
| 文件管理 E2E | 7 条检查通过，0 个页面错误（浏览器模拟 Tauri 命令层，2026-12-29 Windows） |
| 界面截图 QA | **19 个场景**，双工作区、共 **12 个示例文件**，控制台 0 错误（2026-12-29 Windows；含三张灯箱截图与拖拽误关闭回归） |
| Tauri 原生窗口 | 2026-12-29 Windows：安装版（1920×1009 CDP 视口）打开用户 755 行的 `平台账单导入全链路说明.md`，实测 3967×500 Mermaid 内联自然宽、灯箱 100%→125%→159%、拖动后 `scrollLeft` 558.5→738.5、Esc 关闭回阅读态；见 [15](docs/15-图片与流程图灯箱缩放.md)。2026-12-27：`tauri dev` + 安装版验证 `startup_file` 冷启动参数、`lorune:open-file` 单实例转发、打开工作区外 md 自动加父目录、默认阅读态；DSH 菜单显示 `lorune（默认）` 与 `Microsoft Edge`，点「用 lorune 打开」后已开窗口切到 13 标签。12-24 起验证了默认阅读态、写作态正文可见、SQL 高亮/折叠、远程/内联图片、AI 模型切换持久化、胶囊标签、拖宽/重载保持与原生标题栏浅/深色同步（见 [14](docs/14-Windows默认打开md为lorune.md)、[13](docs/13-原生标题栏随主题变白.md)） |
| Windows 安装包 smoke | `lorune-0.2.0-windows-x64-setup.exe` **5.91 MiB（6,193,569 字节，SHA-256 `035dabe…5ad733`）**：静默覆盖安装 `/S` 退出 0 → 以默认关联打开用户长文档 → 安装版 1920×1009 实测 Mermaid 灯箱放大/拖拽/Esc（见 [15](docs/15-图片与流程图灯箱缩放.md)）。上一版（6,185,897 字节，`c61e73…`）的 `.md` 默认关联冷启动、单实例再开 12 文档、DSH 菜单 `lorune（默认）`/`Microsoft Edge` 与 13 标签切换见 [14](docs/14-Windows默认打开md为lorune.md)；再早的原生白标题栏见 [13](docs/13-原生标题栏随主题变白.md)，阅读留白/交互 smoke 见 [12](docs/12-阅读版心留白优化.md)、[11](docs/11-可调面板与彩色语法高亮.md)。安装包未签名；旧版静默卸载记录见 09（2026-12-24，Windows 11 x64） |
| release 构建 | macOS arm64 `.app` 17.05 MiB；zip 7.10 MiB（7,449,239 字节）；Tauri release 编译 24.48 秒（2026-12-23）。Windows x64 NSIS：**5.91 MiB**，Vite 1.97 s、release 编译 **1m 17s**（2026-12-29 灯箱版） |

**体积**：2026-12-29 灯箱版构建的前端入口 JS 为 **147.87 kB（gzip 50.49 kB）**，入口 CSS 为 **45.96 kB（gzip 8.88 kB）**（Vite 报告）。CodeMirror、markdown-it、KaTeX、Mermaid、Prettier、sql-formatter 等大依赖按需加载：编辑器 chunk 1,091.43 kB（gzip 382.07 kB，含 30 多种语言的 CodeMirror 语法包），阅读器 chunk 773.39 kB（gzip 246.06 kB），阅读器 CSS 41.90 kB（gzip 10.98 kB）；与 12-27 相比增长来自图片/流程图灯箱。Mermaid 图表类型仍按需拆分。

**内存与启动**：2026-12-23 的 release 空载 5 秒单次采样中，主进程 + 三个新 WebKit 辅助进程 RSS 合计约 **208.0 MiB**（相加未去重，不是物理内存精确值）；调用 `open -n` 到主进程可见 95 ms，到首个新 WebKit 辅助进程可见 331 ms。这些是**进程可见时点**，不是首帧或窗口可交互时间，也不是统计样本。此前四次采样为 203.7–250.4 MiB；因此“安装包小”成立，但不能宣称“100 MiB 以内的超轻量内存占用”。

### 已知限制

- 发布物包含 **macOS arm64**（2026-12-23，旧品牌）与 **Windows x64 NSIS 安装包**（2026-12-29，含新标识、侧栏落位、编辑体验修复、可调面板、胶囊标签、彩色语法高亮、原生标题栏同步、`.md` 文件关联启动与图片/流程图灯箱；已在 Windows 11 x64 完成静默安装、冷启动/单实例打开 md、DSH 菜单 smoke 与用户长 Mermaid 文档的灯箱实测）。未在 Windows 10、Windows on ARM、Linux 上验证；未生成 `.dmg`、MSI、自动更新签名或公开分发配置。全部本地构建均**未签名、未公证**，Windows SmartScreen 可能提示。
- 未使用真实云端 API Key 联调；AI 的请求头、SSE 流、工具调用与错误映射由本机回环 HTTP 测试覆盖，真实 TLS 与服务差异仍需在发布前实测。
- 原生窗口内的完整交互尚未自动化验证。界面截图与文件管理 E2E 基于浏览器与模拟 Tauri 命令层；2026-12-24 的 Windows 原生检查覆盖 `tauri dev` 与安装版的默认阅读态、写作态正文可见、SQL 高亮/折叠、远程图片、AI 模型列表/切换、胶囊标签与拖宽/重载/恢复，以及品牌/侧栏收起展开；2026-12-27 另验证了文件关联冷启动、单实例转发与 DSH 菜单；2026-12-29 在安装版 1920×1009 下验证了用户 3967×500 Mermaid 文档的灯箱放大/滚轮/拖动/Esc。未在安装版里自动化编辑/保存文件或发起真实 AI 请求；Rust 侧另有真实临时目录、路径围栏和 Tauri IPC 分发测试；没有做 Windows 性能采样。
- Windows 的 `.md` 默认程序是**当前用户系统级**设置（不限于 DSH）；本轮通过 `dsh-md-default` 里的 PS-SFTA 写入 `UserChoiceLatest`，回退与清理见 [14](docs/14-Windows默认打开md为lorune.md)。卸载器不会自动清理这些关联项。
- 大文件（>2 MB）暂不支持编辑，不做 PDF/Office 文档或原始 HTML 渲染；远程图片仅按 Markdown 图片语法加载（`no-referrer`、懒加载）。

## 目录结构

```text
lorune/
├── src/                     # Svelte 5 前端：状态、编辑器、阅读器、AI、组件
├── src-tauri/               # Tauri 2 Rust 后端：workspace / watcher / ai
├── tests/                   # Vitest 前端单元测试
├── scripts/                 # 图标生成、界面截图、文件管理 E2E
├── examples/                # 可同时打开的示例工作区和资料库
├── design/                  # 白底黑字标识原稿（lorune-mark.svg / lorune-icon-1024.png）与 19 张界面截图
├── docs/                    # 选型、架构、验证、安全与变更说明
├── benchmarks/              # 构建、测试、体积与原生 smoke 原始记录
├── releases/                # macOS arm64 包、Windows x64 NSIS 安装包与校验和
└── README.md
```

## 文档

| 文档 | 内容 |
| --- | --- |
| [01 · 技术选型与竞品分析](docs/01-技术选型与竞品分析.md) | 市面编辑器版图、Typora 与 Obsidian 对比、技术选型结论 |
| [02 · 产品与技术架构](docs/02-产品与技术架构.md) | 产品边界、信息架构、模块设计、文件 IO 与冲突协议、AI 安全模型 |
| [03 · 质量验证与性能报告](docs/03-质量验证与性能报告.md) | 自动化检查、构建与发布数据、体积、内存与启动测量、已知缺口 |
| [04 · AI 链路验证与安全说明](docs/04-AI链路验证与安全说明.md) | AI 提案校验、过期规则、协议级测试与验收步骤 |
| [05 · 黑白改版与多工作区](docs/05-黑白改版与多工作区.md) | Typora 式黑白视觉、多根工作区模型与迁移 |
| [06 · 文件系统与高级 Markdown 增强](docs/06-文件系统与高级Markdown增强.md) | 文件监听、文件管理、本地图片、KaTeX、脚注与 Mermaid |
| [07 · 品牌统一为 lorune](docs/07-品牌统一为lorune.md) | 品牌、图标、存储命名空间、发布包与最终复验 |
| [08 · 白底黑字标识与侧栏落位](docs/08-白底黑字标识与侧栏落位.md) | 月点 L. 白底黑字标记、侧栏顶部品牌位、图标重做与 Windows 复验 |
| [09 · Windows安装包构建与验证](docs/09-Windows安装包构建与验证.md) | Windows x64 NSIS 安装包、SHA-256、静默安装/启动/卸载 smoke 与边界 |
| [10 · 编辑体验与模型列表修复](docs/10-编辑体验与模型列表修复.md) | 写作态 CSP 空白修复、Markdown 默认阅读态、代码高亮/折叠/格式化、远程图片与 AI 模型列表 |
| [11 · 可调面板与彩色语法高亮](docs/11-可调面板与彩色语法高亮.md) | 文件栏/AI 助手拖动调节宽度、胶囊标签、多语言彩色高亮、Windows 重打包与验证 |
| [12 · 阅读版心留白优化](docs/12-阅读版心留白优化.md) | 阅读版心加宽、左右留白自适应实测，以及再次重打包与验证 |
| [13 · 原生标题栏随主题变白](docs/13-原生标题栏随主题变白.md) | 原生 Windows 标题栏随有效主题同步（浅色白/深色深）、权限与重新打包验证 |
| [14 · Windows 默认用 lorune 打开 Markdown](docs/14-Windows默认打开md为lorune.md) | DSH 文件卡片走系统 `.md` 关联；Lorune 启动参数/单实例、自动加父目录、PS-SFTA 切换默认与回退 |
| [15 · 图片与流程图灯箱缩放](docs/15-图片与流程图灯箱缩放.md) | 图片/Mermaid 点击灯箱、10%–400% 缩放、滚轮/键盘、拖动与适应窗口；长 Mermaid 自然宽显示与原生实测 |

## 非目标

- 不做云笔记：没有账号、同步、协作或发布服务。
- 不做知识管理平台：没有双链、图谱、块引用、插件市场或内置 Git 客户端。
- 不使用专有文档格式：删掉 lorune 后，文件仍可被任意文本编辑器读取。
- 不让 AI 绕过用户直接写文件；任何模型修改都必须经过 diff 与用户确认。
- 不在当前版本渲染原始 HTML 或执行文档中的脚本；远程图片只按 Markdown 图片语法加载。

## 路线图

- [x] 系统文件监听与外部修改冲突处理（v0.2.0）
- [x] 完整文件管理：新建文件夹、重命名、跨工作区移动、系统废纸篓
- [x] 本地图片预览、KaTeX、脚注与 Mermaid
- [x] 多文件夹工作区与 Typora 式黑白界面
- [ ] 多文档查找替换与更完整的文件树键盘导航
- [ ] PDF / HTML 导出与打印样式
- [x] 设置中获取并展示 AI 模型列表、面板内切换模型（2026-12-24）
- [x] 文件栏 / AI 助手可调宽、胶囊标签与多语言彩色语法高亮（2026-12-24）
- [x] 原生标题栏随浅色/深色主题同步（2026-12-24）
- [x] Windows 默认用 lorune 打开 Markdown（文件关联 + 启动参数 + 单实例，2026-12-27）
- [x] 图片与 Mermaid 图灯箱缩放、拖动与适应窗口（2026-12-29）
- [ ] 设置导入导出（不含密钥）与更丰富的 AI 模型发现
- [x] Windows 11 x64 NSIS 安装包构建、安装/启动/卸载 smoke（2026-12-24）
- [ ] Linux 真机验证、Windows 10/ARM64 验证、代码签名、公证与自动更新
- [ ] 超过 2 MB 文件的只读分块查看

## 许可

本仓库的应用代码目前未附加开源许可证，第三方依赖与字体遵循各自许可证；若计划公开分发或接受外部贡献，请先补充项目 `LICENSE` 并核对依赖许可证。
