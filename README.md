# lorune

> 一间只属于你本机的写作室。轻量、安静的本地 Markdown 与文本编辑器。

![lorune · 黑白写作视图，同时展示两个本地文件夹](design/screenshots/01-writing-light.png)

lorune 打开的是你已有的一个或多个文件夹，而不是另一个“内容仓库”。Markdown、JSON、TXT（以及常见代码/配置文件）直接读写原始文件；没有账号、没有遥测、没有后台云同步。界面围绕写作、阅读和少量必要的整理展开，AI 是可选插件式面板，不配置也能完整使用编辑器。

这个仓库不只是技术方案，也是按方案落地的 **v0.2 可运行桌面应用**。技术选型与竞品分析见 [docs/01-技术选型与竞品分析.md](docs/01-技术选型与竞品分析.md)，产品与技术架构见 [docs/02-产品与技术架构.md](docs/02-产品与技术架构.md)，实际检查/构建/性能结果见 [docs/03-质量验证与性能报告.md](docs/03-质量验证与性能报告.md)，AI 提案边界与协议级验证见 [docs/04-AI链路验证与安全说明.md](docs/04-AI链路验证与安全说明.md)。**2026-12-20 的黑白视觉改版与多根工作区**见 [docs/05-黑白改版与多工作区.md](docs/05-黑白改版与多工作区.md)，**2026-12-22 的文件监听、文件管理与高级 Markdown** 见 [docs/06-文件系统与高级Markdown增强.md](docs/06-文件系统与高级Markdown增强.md)，**2026-12-23 品牌统一为 lorune** 见 [docs/07-品牌统一为lorune.md](docs/07-品牌统一为lorune.md)。

源码项目位于工作目录下的 `lorune/` 文件夹；项目名、npm 与 Cargo 包名、界面与安装包中的产品显示名统一为 `lorune`。2026-12-23 已完成全项目品牌统一，应用图标也换成与黑白界面一致的黑白字标，改名清单与复验见 [docs/07-品牌统一为lorune.md](docs/07-品牌统一为lorune.md)。

## 已实现的能力

### 本地文件夹与文件

- 一次可添加多个本地文件夹到同一个工作区；侧栏按文件夹分组**同时展示全部文件树**，不需要切换“当前文件夹”。每个根都能独立折叠、刷新、新建或从工作区移除（不会删除磁盘文件），搜索会在全部根内一起筛选。
- 读写 Markdown、JSON、TXT，以及 YAML、TOML、INI、CSS、JS/TS、Python、Rust、Shell 等常见文本格式。
- 记住上次打开的全部文件夹和正在编辑的文档；再次启动回到原地。某个文件夹被移走时只跳过该根，其余根仍会出现。
- 多根时新建文件可选择“保存位置”；路径归属会取包含该文件的最深根，也支持添加嵌套目录。
- 文件变化由系统文件监听（Rust `notify`，220 ms 去抖）实时通知界面：树自动刷新，打开中的干净文档载入外部新内容，有本地修改时进入冲突流程。15 秒轮询和窗口聚焦检查作为兜底。
- 完整文件管理：新建文件夹、重命名、跨工作区移动（菜单或拖放）、移入系统废纸篓；打开中的标签在重命名/移动后保留正文和保存目标。没有永久删除命令。
- 隐藏目录与 `node_modules`、`target`、`__pycache__` 不进入文件树，避免预览大工程时拖慢界面。
- 单文件上限 2 MB、最多 5,000 个条目、最深 12 层；超限会明确提示或标记，不悄悄截断内容。

### 写作与阅读

- **写作视图**：CodeMirror 6，Markdown/JSON 语法高亮、撤销/重做、查找替换、当前行高亮。
- **阅读视图**：markdown-it + highlight.js + DOMPurify 渲染标题、段落、列表、表格、引用、代码块、任务列表、脚注、KaTeX 数学公式与 Mermaid 图表；不在本版渲染原始 HTML。Mermaid 只在文档含图时加载，强制 `securityLevel: strict`。
- **本地图片预览**：阅读视图按需读取当前文档相对路径指向的本地图片（PNG / JPEG / GIF / WebP / AVIF / BMP / ICO / SVG，≤25 MB），只允许已加入工作区内的文件；远程图片、`data:` 等地址仍不会自动加载。
- 整体是黑、白、灰的安静界面：浅色纯白纸面、深色中性黑，背景没有渐变或彩色装饰，顶栏和侧栏只留细边框。阅读正文采用舒适行宽和系统无衬线字体；支持浅色、深色、跟随系统三套主题。
- 可调正文字号（14–24 px）和行宽；字体、行距、颜色全部由本地 CSS token 控制。
- 专注模式：隐藏文件栏、标签栏和状态栏，只留下文档与一条轻量退出栏。
- 外部链接仅允许 `http/https/mailto`，由系统浏览器打开；远程图片不自动加载，改为显示占位说明，避免打开文档时向外泄露访问行为。
- JSON 一键整理（2 空格缩进）；Markdown 的一键整理使用 Prettier，按需才加载。
- 自动保存：停止输入 800 ms 后写入；`⌘/Ctrl+S` 可随时手动保存。

### 文件安全

- 后端用 Rust 在真正写入前校验：路径必须属于至少一个已打开文件夹；只编辑文档白名单内 UTF-8 文本。
- 写入采用“同目录临时文件 → 原子替换”，尽量避免半写入文件。
- 保存时携带上次读到的 SHA-256 修订号。磁盘被其他程序改动时不会覆盖：弹出冲突面板，让用户选择重新载入、保留本机内容或暂缓处理。
- 系统文件监听覆盖全部工作区根；另保留窗口聚焦检查与 15 秒轻量轮询作为兜底。文件被移动或删除时给出“重新写回磁盘”的选项。
- 在 Tauri 中关闭窗口前会先尝试保存未保存内容；保存失败或存在冲突不会静默关窗。

### 可选 AI 助手

- 不配置 API Key 时编辑器功能完全不受影响。默认只有 DeepSeek 配置占位；设置中可添加 OpenAI、Anthropic Claude、Ollama（本地模型）或自定义 OpenAI 兼容端点。
- API Key 存进操作系统钥匙串（macOS Keychain / Windows Credential Manager / Linux Secret Service），不写进 localStorage 或项目文件；界面只显示“已配置”，不会回读明文。
- Rust 后端直接向用户配置的服务端点发起流式请求（OpenAI/Anthropic 两种协议），不经过 lorune 的中转服务器。请求内容由当前文档、选区上下文和对话组成，仅在用户点击发送时发出。
- “改稿”模式中模型只能提出 `propose_edits` 工具调用：每条修改先在本地转成 diff，经用户点击应用后才写入编辑缓冲区，而且可以作为一次撤销回退；“问答”模式不提供写工具。
- 聊天记录按文档存到应用数据目录，可清除；不会写入工作区。密钥、对话和文档上下文的具体范围见架构文档。

### 国产化与跨平台取向

- macOS 优先（Apple Silicon 开发/验证），使用系统 WKWebView。
- Tauri 2 的 Windows（WebView2）与 Linux（WebKitGTK）配置已就位；Linux 需要先安装发行版对应的 Tauri 系统依赖，具体构建状态见验证报告。
- 不随包分发 Chromium、Node.js、外部字体或运行时 CDN 资源，网络访问只发生在用户主动配置并发送 AI 请求或打开外部链接时。

## 技术栈一页

| 层 | 选择 | 核心理由 |
| --- | --- | --- |
| 桌面壳 | Tauri 2 (Rust) | 不捆绑 Chromium，原生文件 IO，系统 WebView；以小体积为目标 |
| 前端 | Svelte 5 + TypeScript + Vite 8 | 编译式响应模型，运行时轻；无 Virtual DOM |
| 写作编辑器 | CodeMirror 6 | 成熟查看/编辑基础；Markdown/JSON 语言包；可精确控制扩展成本 |
| 阅读渲染 | markdown-it + highlight.js + DOMPurify | 渲染结果确定、隔离；禁用原始 HTML，DOMPurify 兜底 |
| 格式化 | JSON 原生；Markdown 使用 Prettier | Prettier 体积大，动态 import，绝不进首屏 |
| 状态 | Svelte runes + 小型应用状态类 | 不为几个面板引入 Redux 类依赖；状态逻辑集中可测 |
| 存储 | 原始文件 + OS 钥匙串 + 少量 localStorage | 无数据库、无专有格式；草稿即文件 |
| AI 接入 | Rust `reqwest` + SSE/流式解析 + 工具调用 | 密钥留在后端；模型只能提议修改，用户是最后批准者 |

前端最小首屏 JS（不含操作系统 WebView）构建为 **45.27 KiB gzip**，入口 CSS 为 **8.11 KiB gzip**；CodeMirror、markdown-it、KaTeX/Mermaid、Prettier 等大依赖按需加载。阅读器懒加载 chunk 因 KaTeX/脚注/Mermaid 集成增加到 231.85 KiB gzip（Mermaid 本体进一步拆分为按图类型加载）。完整数据、静态产物体积和测试记录见 [docs/03-质量验证与性能报告.md](docs/03-质量验证与性能报告.md)。

## v0.2 验证结果与构建产物

- 自动化检查（2026-12-23 品牌统一后复验）：`svelte-check` 0 errors / 0 warnings；Vitest **5 个文件、47 项通过**（含 11 项 Markdown 渲染、5 项多工作区/类型路径、19 项 AI 提案规则、8 项审批状态测试）；Rust `cargo test` **29 项通过**（AI 12 + workspace 15 + watcher 2）；`cargo fmt --check`、`cargo clippy --all-targets -- -D warnings` 通过。`scripts/test_file_management_ui.mjs` 文件管理 E2E 通过（7 条检查，0 个页面错误）。
- macOS arm64 release 构建（2026-12-23 品牌统一后重打包，v0.2.0）：`.app` 约 **17.05 MiB**；[`releases/lorune-0.2.0-macos-arm64.zip`](releases/lorune-0.2.0-macos-arm64.zip) 为 **7.10 MiB**（7,449,239 字节），校验和见 [`releases/SHA256SUMS`](releases/SHA256SUMS)。另有未压缩的 [`releases/macos-arm64/lorune.app`](releases/macos-arm64/lorune.app)。体积主要来自 KaTeX、脚注与 Mermaid 等高级渲染懒加载资源。
- 本机构建未签名、未公证，只针对 macOS arm64；没有 Windows/Linux 安装包，也没有真实 AI Key 联调。AI 的 SSE、请求头和工具调用解析已用本机回环 HTTP 测试验证，但没有向真实云端服务发过请求。
- 原生窗口的完整交互尚未自动化验证：当前九张截图是浏览器中模拟 Tauri 命令层生成的界面 QA（包含同时展示两个文件夹、从第二文件夹打开文件、新建文件位置选择、高级排版与 Mermaid）。文件管理另用 Playwright 模拟命令层做自动点击 E2E。新 release 只做了“能启动、无崩溃、进程可见”的 smoke。
- 2026-12-23 品牌统一后的 v0.2.0 release 空载 5 s 单次采样中，主进程 + 三个新 WebKit 辅助进程的 RSS 合计约 **208.0 MiB**（主进程 95 ms 可见，首个 WebKit helper 331 ms 可见）；此前四次为 237.7 / 250.4 / 205.8 / 203.7 MiB（相加未去重，不是物理内存精确值，也不是首帧时间）。因此“小安装体积”成立，但不能把它宣传为 100 MiB 以内的超轻量内存占用；完整口径、启动时点和限制见 [验证报告](docs/03-质量验证与性能报告.md)、[品牌统一说明](docs/07-品牌统一为lorune.md) 与 [上一轮说明](docs/06-文件系统与高级Markdown增强.md)。

## 运行与构建

环境要求：Node.js 20.19+ 或 22.12+（本机用 26.6.0 验证）、Rust stable、系统 C 编译工具链，以及目标系统的 [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/)。macOS 需要 Xcode Command Line Tools；Windows 需要 WebView2 Runtime；Linux 需要 WebKitGTK 等包。

```bash
npm install                 # 安装依赖
npm run tauri dev           # 启动桌面应用（前端热更新）
npm run tauri build         # 产出当前平台的发布包

npm run check               # Svelte + TypeScript 静态检查
npm test                    # 前端单元测试（Vitest）

(cd src-tauri && cargo check && cargo test)   # Rust 检查与单元测试
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings)
```

仅做前端视觉检查可以运行 `npm run build && npm run preview`，但工作区的文件读写依赖 Tauri 的命令，纯浏览器只能看到欢迎页。本仓库的 UI 截图是通过 `scripts/capture_ui.mjs` 在浏览器中用模拟的 Tauri 命令层生成，属于可重复的界面 QA；真实文件读写由 Rust 后端负责。当前没有可用的原生窗口自动化授权，所以未在真实 .app 窗口内点击操作。

示例资料在 [examples/示例工作区](examples/示例工作区) 与 [examples/资料库](examples/资料库)（共 10 个文件，含图片、高级排版和 Mermaid 示例）：用「添加文件夹」把两个目录都加入，就能看到截图里的多根文件树和《欢迎回来.md》；打开《高级排版.md》并切到阅读视图查看本地图片、公式、脚注和图表。

## 目录结构

```text
lorune/
├── src/                         # Svelte 前端
│   ├── App.svelte               # 窗口装配、懒加载、启动与键盘指令
│   ├── app.css                  # 设计 token、基础样式
│   └── lib/
│       ├── api.ts               # Tauri invoke 封装
│       ├── agent.ts             # AI 对话编排、diff 提案与应用
│       ├── markdown.ts          # 阅读渲染与大纲
│       ├── highlight.ts         # 语言注册与高亮
│       ├── format.ts            # JSON / Markdown 格式化
│       ├── state/               # app / ai 两个 runes 状态模块
│       ├── editor/              # CodeMirror 6 实例、主题与注册表
│       └── components/          # 顶栏、文件栏、编辑/阅读、AI、设置、弹层
├── src-tauri/                   # Tauri 2 + Rust 后端
│   ├── src/workspace.rs         # 多根工作区、路径围栏、保存/冲突、文件管理、图片读取
│   ├── src/watcher.rs           # notify 文件监听、去抖、workspace-changed 事件
│   ├── src/ai.rs                # 流式 AI、协议转换、钥匙串、对话存档
│   ├── src/error.rs             # 统一错误类型
│   ├── capabilities/default.json# 最小权限清单
│   ├── icons/                   # 生成的平台图标
│   └── tauri.conf.json          # 窗口、CSP、构建配置
├── tests/                       # 前端单测
├── examples/                     # 两个可同时打开的演示文件夹（共 10 个文件）
├── design/
│   ├── lorune-icon-1024.png     # 应用图标原稿
│   └── screenshots/             # 9 张界面 QA 截图（浏览器模拟 Tauri）
├── docs/                        # 选型、架构、验证报告、黑白与多工作区说明
├── scripts/                     # 图标生成、UI 截图脚本
├── benchmarks/                  # 测试/构建/性能采样记录（见验证报告）
└── releases/                    # macOS release .app、zip 与发布说明
```

## 这个版本刻意不做什么

- 不是云笔记：没有账号、同步、协作、发布服务。
- 不是知识管理平台：没有双向链接图谱、块引用、插件市场、内置 Git 客户端。
- 导入的 Markdown 不会被锁进数据库；删掉 lorune，文件仍然可以被任何文本编辑器读取。
- 非目标功能不会偷塞进首屏：AI 面板与 Mermaid 图表仍按需加载；PDF、Git、插件系统暂不在主线中。
- AI 不会绕过用户直接改文件：任何工具修改都必须先显示 diff 并由用户确认。
- 暂不渲染原始 HTML/远程图片，这是降低攻击面与隐私泄露的主动取舍，不是渲染能力缺失。

## 路线图

- [x] 按文件系统事件感知外部修改（v0.2.0，`notify`；15 秒轮询保留为兜底）
- [x] 完整文件管理：新建文件夹、重命名、跨工作区移动、系统废纸篓
- [x] 本地图片预览（25 MB 上限、格式白名单、工作区路径围栏）
- [x] 高级 Markdown：脚注、KaTeX、Mermaid（懒加载与严格安全级）
- [ ] 多文档查找替换与更好的文件树键盘导航
- [ ] PDF/HTML 导出与打印样式（复用阅读视图）
- [ ] 设置导入导出（不含密钥）；AI 提供商更丰富的模型发现与连接测试
- [ ] Windows/Linux 真机验证与签名、公证、自动更新（另行设计）
- [ ] 超过 2 MB 文件的只读分块查看方案（现在明确拒绝编辑）
- [ ] 可选内置 Git 状态指示（不默认启用）

## 文档索引

- [技术选型与竞品分析](docs/01-技术选型与竞品分析.md) — 市面编辑器版图、Typora / Obsidian 深拆、为什么选 Tauri 2 + Svelte 5 + CodeMirror 6
- [产品架构与技术架构](docs/02-产品与技术架构.md) — 用户、边界、信息架构、模块图、文件 IO 与冲突协议、AI 安全边界、性能预算
- [质量验证与性能报告](docs/03-质量验证与性能报告.md) — 检查/测试/构建结果、界面 QA、体积与实际测量、已知缺口
- [AI 链路验证与安全说明](docs/04-AI链路验证与安全说明.md) — 模型工具提案的校验/过期规则、27 项前端 AI 测试、Rust 回环 HTTP 协议测试、未验证范围与真实 Key 验收步骤
- [黑白改版与多工作区](docs/05-黑白改版与多工作区.md) — Typora 式黑白视觉取舍、多根工作区模型与 IPC、迁移；2026-12-20 的历史快照（当时 42/22 项测试、7 张截图），最新数据见 03 与 06
- [文件系统与高级 Markdown 增强](docs/06-文件系统与高级Markdown增强.md) — 系统文件监听、完整文件管理、本地图片预览、KaTeX/脚注/Mermaid、v0.2.0 复验结果
- [品牌统一为 lorune](docs/07-品牌统一为lorune.md) — 2026-12-23 全项目改名范围、黑白字标、发布包与复验记录

## 许可

本仓库的应用代码作为本地项目交付，未附加开源许可证；图标、字体与依赖遵循各自许可。引用第三方库的许可证以 `node_modules` 和 `src-tauri/Cargo.lock` 中的实际包为准。
