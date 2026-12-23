# lorune

**本地优先的 Markdown 与纯文本编辑器，为安静、专注的写作而设计。**

![lorune 写作视图：黑白界面，同时展示多个本地文件夹](design/screenshots/01-writing-light.png)

![version](https://img.shields.io/badge/version-0.2.0-111111?style=flat-square)
![platform](https://img.shields.io/badge/platform-macOS%20arm64-555555?style=flat-square)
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
- 全局搜索在所有根目录中一起筛选。
- 单文件上限 2 MB，最多 5,000 个条目、12 层目录；超限会明确提示或标记，不截断内容。

### 写作与阅读

- **写作视图**：CodeMirror 6，Markdown/JSON 语法高亮、撤销/重做、查找替换、当前行高亮。
- **阅读视图**：markdown-it + highlight.js + DOMPurify，支持标题、列表、表格、引用、代码块、任务列表、脚注、KaTeX 数学公式与 Mermaid 图表。
- **本地图片**：按需读取文档相对路径引用的本地图片，支持 PNG、JPEG、GIF、WebP、AVIF、BMP、ICO、SVG，单张不超过 25 MB；图片必须位于已打开的工作区内。
- 浅色、深色、跟随系统三套主题；可调正文字号（14–24 px）与正文宽度。
- 专注模式可隐藏文件栏、标签栏和状态栏，只保留文档与轻量退出入口。
- JSON 一键整理（2 空格缩进）；Markdown 一键整理使用 Prettier，按需加载。
- 停止输入 800 ms 后自动保存，也可随时使用 `⌘/Ctrl+S` 手动保存。
- 外部链接仅允许 `http`、`https`、`mailto`，由系统浏览器打开；原始 HTML 和远程图片不会自动渲染，降低攻击面并避免意外网络访问。

### 文件管理与安全

- **文件管理**：新建文件/文件夹、重命名、跨工作区移动（菜单或拖放）、移入系统废纸篓；打开中的标签在重命名或移动后保留正文、标签与保存目标。
- **系统文件监听**：Rust `notify` + 220 ms 去抖，变化后自动刷新文件树；外部改动会刷新干净的文档，有本地修改时进入冲突流程。15 秒轻量轮询与窗口聚焦检查作为兜底。
- **路径围栏**：所有读写路径都必须属于已打开的工作区，拒绝通过 `..`、绝对路径或符号链接访问工作区之外的文件。
- **可靠保存**：保存时携带上次读取的 SHA-256 修订号；若磁盘内容已被其他程序改动，不会覆盖，而是让用户选择重新载入、保留本机内容或暂缓处理。写入采用同目录临时文件加原子替换。
- **删除可恢复**：文件移入系统废纸篓，不提供永久删除命令。
- 关闭窗口前先尝试保存未保存内容；保存失败或存在冲突时不会静默退出。

### 可选 AI 助手

- 支持 DeepSeek、OpenAI、Anthropic Claude、Ollama 本地模型及自定义 OpenAI 兼容端点；不配置 API Key 时不影响编辑器其他功能。
- API Key 保存在操作系统钥匙串（macOS Keychain、Windows Credential Manager、Linux Secret Service），不会写入项目文件或 `localStorage`，界面也只显示“已配置”。
- Rust 后端直接向用户配置的端点发起流式请求，支持 OpenAI 与 Anthropic 两种协议，不经过 lorune 的中转服务器。
- 改稿模式中，模型只能通过 `propose_edits` 工具提出修改；每条修改先在本地生成 diff，用户确认后才写入编辑缓冲区，并可一次撤销。问答模式不提供写工具。
- 对话按文档保存在应用数据目录，可一键清除，不写入工作区。

## 界面预览

| 阅读视图 · 深色 | 高级排版：公式、脚注、本地图片 |
| :---: | :---: |
| ![深色阅读视图](design/screenshots/04-reading-dark.png) | ![高级排版](design/screenshots/07-advanced-light.png) |

其余截图位于 [`design/screenshots/`](design/screenshots/)：欢迎页、写作/阅读、设置、AI 助手、新建文件、多根工作区和 Mermaid。截图由 [`scripts/capture_ui.mjs`](scripts/capture_ui.mjs) 对真实前端与模拟 Tauri 命令层生成，是可复现的界面 QA，不代表原生窗口自动化测试结果。

## 技术架构

| 层 | 技术 | 职责 |
| --- | --- | --- |
| 桌面壳 | Tauri 2 + Rust | 原生窗口、文件 IO、事件、系统钥匙串；使用系统 WebView，不捆绑 Chromium |
| 前端 | Svelte 5（runes）+ TypeScript + Vite 8 | 界面、应用状态、懒加载 |
| 编辑器 | CodeMirror 6 | Markdown/JSON 编辑、查找替换、撤销重做 |
| 阅读与渲染 | markdown-it、highlight.js、DOMPurify、KaTeX、Mermaid | 渲染、高亮、清洗；公式与图表按需加载 |
| 格式化 | JSON 原生实现；Prettier | Markdown 与代码块格式化，动态 import |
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

### 使用 macOS 安装包

- 下载 [`releases/lorune-0.2.0-macos-arm64.zip`](releases/lorune-0.2.0-macos-arm64.zip)（7.10 MiB），解压后打开 `lorune.app`。
- 详细说明与校验和见 [`releases/README.md`](releases/README.md) 和 [`releases/SHA256SUMS`](releases/SHA256SUMS)。
- 当前构建仅支持 **macOS arm64**、未签名、未公证；若被 Gatekeeper 拦截，可在 Finder 中右键 `lorune.app` →「打开」。
- 可选示例：把 [`examples/示例工作区`](examples/示例工作区) 与 [`examples/资料库`](examples/资料库) 一起添加，打开《欢迎回来.md》或《高级排版.md》。

### 从源码运行

环境要求：

- Node.js 20.19+ 或 22.12+（当前在 Node.js 26.6.0 上验证）
- Rust stable 与 Cargo
- 对应平台的 [Tauri 2 系统依赖](https://v2.tauri.app/start/prerequisites/)：macOS 需要 Xcode Command Line Tools，Windows 需要 WebView2，Linux 需要 WebKitGTK 等
- 若 `cargo` 不在当前 shell 的 `PATH` 中，先执行 `source "$HOME/.cargo/env"`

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

## 验证结果

以下结果于 **2026-12-23** 在 Apple Silicon Mac、macOS 26.2 上复验；完整命令、原始日志与历史口径见 [质量验证与性能报告](docs/03-质量验证与性能报告.md) 与 [`benchmarks/`](benchmarks/)。

| 检查 | 结果 |
| --- | --- |
| Svelte / TypeScript 静态检查 | 0 errors，0 warnings |
| 前端单元测试 | Vitest：5 个文件、47 项通过 |
| Rust 测试 | 29 项通过（AI 12、workspace 15、watcher 2） |
| Rust 格式与 Clippy | `cargo fmt --check`、`cargo clippy --all-targets -- -D warnings` 通过 |
| 前端生产构建 | 通过（1,615 个模块）；仍有懒加载 chunk 超过 500 kB 的 Vite 提示 |
| 文件管理 E2E | 7 条检查通过，0 个页面错误（浏览器模拟 Tauri 命令层） |
| 界面截图 QA | 9 个场景，双工作区、共 10 个示例文件，控制台 0 错误 |
| release 构建 | macOS arm64 `.app` 17.05 MiB；zip 7.10 MiB（7,449,239 字节）；Tauri release 编译 24.48 秒 |

**体积**：前端最小首屏 JS 为 **45.27 KiB gzip**，入口 CSS 为 **8.11 KiB gzip**；CodeMirror、markdown-it、KaTeX、Mermaid、Prettier 等大依赖按需加载。阅读器懒加载 chunk 为 231.85 KiB gzip，Mermaid 图表类型进一步拆分后按需加载。

**内存与启动**：2026-12-23 的 release 空载 5 秒单次采样中，主进程 + 三个新 WebKit 辅助进程 RSS 合计约 **208.0 MiB**（相加未去重，不是物理内存精确值）；调用 `open -n` 到主进程可见 95 ms，到首个新 WebKit 辅助进程可见 331 ms。这些是**进程可见时点**，不是首帧或窗口可交互时间，也不是统计样本。此前四次采样为 203.7–250.4 MiB；因此“安装包小”成立，但不能宣称“100 MiB 以内的超轻量内存占用”。

### 已知限制

- 仅验证并发布 **macOS arm64**；Windows/Linux 配置存在但未做真机验证，也未生成安装包。应用未签名、未公证，无 `.dmg`、自动更新或公开分发配置。
- 未使用真实云端 API Key 联调；AI 的请求头、SSE 流、工具调用与错误映射由本机回环 HTTP 测试覆盖，真实 TLS 与服务差异仍需在发布前实测。
- 原生窗口内的完整交互尚未自动化验证。界面截图与文件管理 E2E 基于浏览器与模拟 Tauri 命令层；Rust 侧另有真实临时目录、路径围栏和 Tauri IPC 分发测试；release 仅做进程级启动 smoke。
- 大文件（>2 MB）暂不支持编辑，不做 PDF/Office 文档或原始 HTML/远程图片渲染。

## 目录结构

```text
lorune/
├── src/                     # Svelte 5 前端：状态、编辑器、阅读器、AI、组件
├── src-tauri/               # Tauri 2 Rust 后端：workspace / watcher / ai
├── tests/                   # Vitest 前端单元测试
├── scripts/                 # 图标生成、界面截图、文件管理 E2E
├── examples/                # 可同时打开的示例工作区和资料库
├── design/                  # 黑白图标原稿与 9 张界面截图
├── docs/                    # 选型、架构、验证、安全与变更说明
├── benchmarks/              # 构建、测试、体积与原生 smoke 原始记录
├── releases/                # macOS arm64 应用包、zip 与校验和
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

## 非目标

- 不做云笔记：没有账号、同步、协作或发布服务。
- 不做知识管理平台：没有双链、图谱、块引用、插件市场或内置 Git 客户端。
- 不使用专有文档格式：删掉 lorune 后，文件仍可被任意文本编辑器读取。
- 不让 AI 绕过用户直接写文件；任何模型修改都必须经过 diff 与用户确认。
- 不在当前版本渲染原始 HTML、远程图片或执行文档中的脚本。

## 路线图

- [x] 系统文件监听与外部修改冲突处理（v0.2.0）
- [x] 完整文件管理：新建文件夹、重命名、跨工作区移动、系统废纸篓
- [x] 本地图片预览、KaTeX、脚注与 Mermaid
- [x] 多文件夹工作区与 Typora 式黑白界面
- [ ] 多文档查找替换与更完整的文件树键盘导航
- [ ] PDF / HTML 导出与打印样式
- [ ] 设置导入导出（不含密钥）与更丰富的 AI 模型发现
- [ ] Windows / Linux 真机验证、代码签名、公证与自动更新
- [ ] 超过 2 MB 文件的只读分块查看

## 许可

本仓库的应用代码目前未附加开源许可证，第三方依赖与字体遵循各自许可证；若计划公开分发或接受外部贡献，请先补充项目 `LICENSE` 并核对依赖许可证。
