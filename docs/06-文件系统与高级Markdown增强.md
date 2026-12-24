# 06 · 文件监听、完整文件管理与高级 Markdown

> 更新日期：2026-12-22（功能）；2026-12-23 品牌统一后复验。对应版本：lorune **v0.2.0**（在 v0.1 / 12-20 黑白多工作区改版之上）。品牌统一的范围与最新发布物见 [07-品牌统一为lorune.md](07-品牌统一为lorune.md) 和 [03-质量验证与性能报告.md](03-质量验证与性能报告.md)。
>
> 本轮范围：系统文件监听、完整文件管理（新建文件夹 / 重命名 / 跨工作区移动 / 移入废纸篓）、阅读视图本地图片预览、脚注 / 数学公式 / Mermaid 等高级 Markdown。视觉和 AI 的边界保持不变。
>
> **2026-12-24 后续更新**：按用户要求，远程 `http(s)`/协议相对/`data:image` 图片现在会由阅读视图直接渲染（`no-referrer`、懒加载），`file://` 也先转为工作区内的本地读取；原始 HTML 仍不渲染。详见 [10-编辑体验与模型列表修复.md](10-编辑体验与模型列表修复.md)。本文关于“远程图片被拒绝”“47 项测试/11 张截图”等为 2026-12-22/23 当时状态。
>
> **2026-12-24 最终更新**：代码文件的彩色语法高亮、可调面板与胶囊标签见 [11-可调面板与彩色语法高亮.md](11-可调面板与彩色语法高亮.md)。

## 1. 结论与边界

- 文件变化由 `notify` 系统监听（macOS FSEvents、Windows ReadDirectoryChangesW、Linux inotify；跨平台由 notify 封装），以 220 ms 去抖后通过 `workspace-changed` 事件通知前端。15 秒轮询和窗口聚焦检查仍保留为兜底，不再是唯一手段。
- 文件管理覆盖创建、重命名、跨根移动、移入系统废纸篓；所有操作都在 Rust 路径围栏内完成。没有“永久删除”命令。
- 阅读视图只读取已加入工作区、文档相对路径能够到达的文件图片；远程图片、`data:` 地址和工作区外路径都被拒绝。图片大小上限 25 MB，格式白名单为 PNG / JPEG / GIF / WebP / AVIF / BMP / ICO / SVG。
- 阅读视图新增脚注、KaTeX 行内与块级公式、Mermaid 图表、任务列表和更完整的表格。原始 HTML 仍然关闭；Mermaid 使用 `securityLevel: 'strict'`，按需加载。
- **仍未做的验证**：没有真实原生窗口内的自动点击（沿用桌面权限未授予的限制）；没有 Windows/Linux 真机；真实 AI Key 联调仍未做。本轮截图和文件管理 UI 自动化都在 Playwright + Chrome 中模拟 Tauri 命令层运行。

## 2. 系统文件监听

| 位置 | 行为 |
| --- | --- |
| `src-tauri/src/watcher.rs` (`WatchState`, `spawn_watch`) | 每个已打开根持有一个 `notify::RecommendedWatcher` 与去抖线程。监听是递归的，`open_workspace` 成功构造树后挂接；`remove_workspace` 解除监听并 join 线程。 |
| 去抖与过滤 | 读取/访问类事件不触发刷新；220 ms 时间窗内的事件合并去重；忽略隐藏目录与 `.DS_Store`、`node_modules`、`target`、`__pycache__`、原子保存临时文件 `.lorune-save-*`，保留 `.well-known`。 |
| 事件 | `workspace-changed` 载荷 `{ root, paths }`（camelCase）。事件只表示“有需要重读的路径”，真实改动仍经路径围栏和 `read_text_file` / `get_file_snapshot` 重新检查。 |
| 前端 | `api.listenWorkspaceChanges(callback)` 使用 Tauri `event.listen`；`App.svelte` 在 `onMount` 订阅、卸载时取消；`AppState.scheduleRefresh()` 用 90 ms 合并短时间内的连续事件，然后刷新根树并对**当前活跃文档**执行 `checkExternalActive()`。 |
| 兜底 | 窗口重新获得焦点时检查活跃文档，每 15 秒轻量轮询作为后备。文档干净时自动载入外部新内容；有本地修改时进入冲突流程，不覆盖磁盘。 |

限制：监听回调只对“文件树展示范围内”的路径发通知；先保存再监听等极端时序由自动保存 revision 校验兜底。一个目录监听失败不会阻断该根打开，刷新按钮和 15 秒兜底仍可用。

## 3. 完整文件管理

Rust 命令（`workspace.rs`，在 `lib.rs` 注册）：

| 命令 | 要点 |
| --- | --- |
| `create_folder(root, parent, name)` | 在已加入根的已注册目录中创建文件夹；`parent` 必须位于该根下且是目录，可选省略。文件夹名校验与新建文件一致（非法字符、保留名、路径分隔符等拒绝）。 |
| `rename_entry(path, new_name)` | 只允许重命名一个直接子项；根目录以及根的直接/间接祖先受保护。扩展名可以改变（例如 TXT → MD），前端会按新文件名重新分类并保留打开标签。 |
| `move_entry(path, dest_root, dest_parent)` | 支持同根内移动和跨已打开工作区根移动；目标必须是已注册目录，不能把目录移入自身后代；目标同名冲突应显式报错，不覆盖。 |
| `trash_entry(path)` | 调用系统废纸篓（`trash` crate，macOS 废纸篓 / Windows 回收站 / FreeDesktop Trash），可恢复；不提供永久删除。根目录及祖先受保护。 |
| `create_text_file(root, parent, name, kind)` | 新增可选 `parent` 参数，可在特定文件夹里直接新建文件，不再只能建在根目录。 |

前端行为：

- `Sidebar.svelte` 的文件/文件夹行有“•••”操作菜单与原生拖放；目录可从菜单新建、重命名、移动、移入废纸篓。`ManageDialog.svelte` 负责新建文件夹、重命名、移动的目标选择、输入校验与错误展示。
- 状态机（`AppState`）在重命名或移动前刷新/合并待完成保存，移动打开中的文档时同步更新 `DocTab` 的 `path` / `root` / `name` / `relativePath`；跨根移动后标签、正文、未保存内容与后续保存目标保持一致。删除会先处理打开标签，再刷新树。
- 根列表与文件树仍由 Rust 收口；监听事件在文件操作后触发刷新。前端不会直接调用系统命令或通用 fs API（Tauri 能力清单仍无 fs/shell 权限）。

## 4. 本地图片预览

- `read_local_image(doc_path, src)`：`src` 只接受相对路径，相对当前文档所在目录解析；百分号编码（如 `%20`）解码；经 `ensure_in_workspace` 校验 canonical 路径必须在已打开根内并用 `containing_root` 归属；只允许常规文件。`http(s)`、`data:`、`asset:` 等外部或伪协议返回 `REMOTE_IMAGE_BLOCKED`；路径越界返回错误。
- 返回 `data:<mime>;base64,…` 前端再构造 `<img>`（`loading=lazy`、`decoding=async`、不可拖拽）；不在 Markdown 渲染阶段自动请求网络。SVG 以图片元素显示，不内联脚本。
- 渲染器先将图片渲染成安全的惰性占位（保留 alt、title、src），阅读视图异步补水；加载中、已加载、失败是显式状态。失败时在占位内显示中文原因，不抛到控制台。
- 预览仅在阅读视图发生；写作视图仍只编辑 Markdown 源文本，不把 base64 写入文档。
- 大小限制 `MAX_IMAGE_BYTES = 25 MB`；格式与 MIME：`png`、`jpg/jpeg`、`gif`、`webp`、`avif`、`bmp`、`ico`、`svg`。

## 5. 高级 Markdown

| 能力 | 实现 |
| --- | --- |
| 数学公式 | `@vscode/markdown-it-katex` + `katex`；支持 `$…$` 与 `$$…$$` / 数学围栏；`throwOnError:false`，错误用中性灰显示。KaTeX 样式随 `MarkdownView` 懒加载。 |
| 脚注 | `markdown-it-footnote`；脚注编号与返回引用在阅读页末尾。 |
| Mermaid | `mermaid` **仅当文档含 mermaid 围栏时动态 import**；`securityLevel:'strict'`；生成后作为 SVG 替换代码块。浅色/深色按页面 `data-theme` 切换，使用中性灰 node/line/label 配色，监听 `data-theme` 变化后重渲染。失败保留源码并显示可读错误。 |
| 任务列表与表格 | `markdown-it-task-lists`（复选框 disabled，仅阅读展示）；GFM 表格、链接自动识别、删除线等 markdown-it 默认能力。 |
| 安全边界 | `html:false` 不渲染原始 HTML；输出经 DOMPurify + hooks（外链补 `rel`，禁用输入控件，去掉 `javascript:`）；Mermaid 严格安全级；远程图片不进入页面且后端拒绝。 |
| 写作视图 | CodeMirror 6 仍编辑原始 Markdown；格式整理仍由 Prettier（含 TypeScript 插件）按需加载。 |

### 5.1 体积代价与取舍

`MarkdownView` 懒加载 chunk 从 80.63 KiB gzip 增至 **231.85 KiB gzip**（KaTeX/脚注/Mermaid 集成）。Mermaid 本体被拆成很多按图表类型加载的小 chunk，只在文档确实含 mermaid 图时拉取。入口 JS 从 40.76 KiB 变为 **45.27 KiB gzip**，入口 CSS 从 7.56 KiB 变为 **8.11 KiB gzip**；CodeMirror 编辑器 chunk 仍为 183.68 KiB。纯文本/JSON/不使用数学和 Mermaid 的 Markdown 文档不会加载 Mermaid 主包。

## 6. 自动化验证（2026-12-22 功能验证；2026-12-23 品牌统一后复验）

| 检查 | 结果 |
| --- | --- |
| `npm run check` | 0 errors / 0 warnings |
| `npm test` | 5 个文件，**47 项通过**：markdown 11、format 4、multi-workspace 5、proposal-rules 19、proposal-state 8 |
| `cargo test` | **29 项通过**：AI 12、workspace 15、watcher 2 |
| `cargo fmt --check` / `cargo clippy --all-targets -- -D warnings` | 通过（无差异） |
| `npm run build` | 通过；本机两次运行约 0.65–1.03 s（不含 Rust 构建），仍有 Mermaid/渲染/编辑器等懒加载 chunk >500 kB 的 Vite 警告 |
| 文件管理 UI E2E | `scripts/test_file_management_ui.mjs` 通过：两侧栏同时展示；模拟 `workspace-changed` 事件刷新并打开外部新增文件；在第二根新建 Markdown；在第一根新建文件夹；重命名保持打开标签与正文；跨工作区移入子文件夹；移入废纸篓后关闭标签并刷新树；0 页面错误 |
| 界面截图 QA | 9 个场景（新增 `07-advanced-light.png`、`08-mermaid-light.png`），两份示例根共 10 个文件，控制台 0 error |
| 原生 release smoke（v0.2.0 品牌统一版，单次、空载、已缓存） | 主进程 95 ms 可见，首个 WebKit 辅助进程 331 ms 可见；5 s 后主进程 111,584 + GPU 38,640 + Networking 15,536 + WebContent 47,200 KiB，合计 **208.0 MiB**（未去重，不是首帧时间）；此前 12-22 采样为 203.7 MiB；启动后应用已退出 |
| release 产物（未签名、未公证） | `.app` 17.05 MiB；zip `releases/lorune-0.2.0-macos-arm64.zip` 7,449,239 字节（7.10 MiB）；校验和见 `releases/SHA256SUMS` |

新增 Rust 测试：

- `workspace.rs`：`tauri_file_management_commands_round_trip_through_ipc` 用真实 Tauri 命令分发（`tauri::test`）验证新建文件夹/文件、重命名、跨目录移动、废纸篓删除的分发、参数与文件效果；`creation_parents_must_be_registered_directories`、`roots_and_their_ancestors_are_protected_from_tree_edits`、`move_helper_moves_a_file_into_a_child_directory`、`local_images_are_percent_decoded_and_path_fenced` 覆盖注册目录、根保护、移动路径和图片解码围栏。其余沿用原路径围栏、冲突、原子写与多根测试。
- `watcher.rs`：`noise_paths_are_filtered` 与 `a_new_file_produces_a_debounced_notification`。后者使用临时目录和真实 notify watcher，验证新建文件能收到去抖后的路径通知。
- 前端新增/改动：Markdown 测试新增 KaTeX、脚注、Mermaid 围栏标记、图片惰性地址 4 项；多根路径新增 1 项“重命名后的文件类型与后端一致”；文件管理 E2E 通过 Chrome/Playwright 模拟命令层覆盖 UI 状态更新。

复现：

```bash
# 前端
npm run check && npm test && npm run build
# Rust
export PATH="$HOME/.cargo/bin:$PATH"
cargo test --manifest-path src-tauri/Cargo.toml
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
# 浏览器 UI 自动化（需先 npm run preview -- --host 127.0.0.1 --port 4173）
node scripts/capture_ui.mjs
node scripts/test_file_management_ui.mjs
```

原始记录：`benchmarks/frontend-check.txt`、`frontend-tests.txt`、`frontend-build.txt`、`frontend-sizes.txt`、`rust-tests.txt`、`rust-clippy.txt`、`rust-fmt.txt`、`file-management-ui-e2e.txt`、`ui-capture.txt`、`native-release-smoke-20261222.txt`、`tauri-build-release.txt`（12-22 构建记录见构建日志与 release README）。

## 7. 已知限制

- **原生窗口还未自动点击**：本机桌面辅助功能/录屏权限未授予，无法在 .app 原生窗口里驱动指针。文件管理自动化在 Chrome 中模拟 Tauri 命令层；Rust 命令级回环测试补充了 IPC 分发验证。真实文件选择框、系统废纸篓和真实 WYSIWYG 渲染仍需人工验收。
- **跨平台**：notify 的底层实现是 Linux inotify、Windows ReadDirectoryChangesW；代码只在 macOS arm64 上实际构建和测试。Windows/Linux 的 watcher 行为、ffi 与打包未验证。
- **大目录/大文档性能**：仍没有 5,000 条目、2 MB 文档、长文档渲染和内存的定量基准。监听忽略目录、树的上限与原有 2 MB 文本上限不变。
- **远程图片**：不支持且默认阻断；没有“允许远程图片”的开关。本地图片仅支持上述格式与 25 MB 上限。
- **高级 Markdown 非 CMS**：仍为双视图（源文本 / 渲染）；Mermaid 渲染失败会保留源码，不承诺所有 Mermaid 图语法或所有 KaTeX 扩展。
- **AI 与签名**：AI 真实服务联调、Windows/Linux 打包、签名、公证与自动更新仍未完成，沿用 `docs/03` / `docs/04` 的边界。

本轮与上一轮的主要入口变更：`src-tauri/src/watcher.rs`（新增）、`src-tauri/src/workspace.rs`、`src-tauri/src/lib.rs`（注册命令）、`src/lib/api.ts`、`src/lib/state/app.svelte.ts`、`src/lib/components/Sidebar.svelte`、`ManageDialog.svelte`（新增）、`NewFileModal.svelte`、`MarkdownView.svelte`、`markdown.ts`、`icon` 图标集。上一轮说明见 [05-黑白改版与多工作区](05-黑白改版与多工作区.md)。
