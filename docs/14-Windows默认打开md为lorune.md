# 14 · Windows 默认用 lorune 打开 Markdown

> 日期：2026-12-27。对应版本：lorune v0.2.0。范围：让 DSH（DeepSeek Harness）文件卡片里的 Markdown 默认由 lorune 打开，Microsoft Edge 保留为「更多打开方式」里的第二选择；并让 lorune 真正接住 Windows 递给它的文件参数。
>
> 本轮同时改了 Lorune 源码（启动参数 + 单实例）和当前 Windows 用户的 `.md` 文件关联。没有改 DSH 安装目录或 DSH profile——DSH 的 open-in-app 不提供单独的「首选程序」设置，它读取的就是 Windows 文件关联。

## 1. 背景与判断

DSH 的文件卡片会把文件按操作系统关联列出「用 X 打开」和「更多打开方式」。在改动之前：

- `.md` 的默认程序是 **Microsoft Edge**（DSH 主按钮显示「用 Microsoft Edge 打开」，菜单里标「Microsoft Edge（默认）」）。
- lorune 安装版已经出现在 `.md` 的候选里（`HKCU\Software\Classes\.md\OpenWithProgids` 有登记），但 `UserChoiceLatest\ProgId = Applications\msedge.exe` 决定了默认仍是 Edge。
- 用 `IApplicationAssociationRegistration`（CLSID `591209C7-…`）想通过文档设置默认程序，COM 返回 `0x80040154`（Class not registered）；此系统是 Windows 11 26H2，`UserChoiceLatest` 之下旧式 UserChoice 只有空壳/不完整。
- 用 `assoc .md` / `ftype` 只能读出注册表模板，不能反映当前用户的最终选择。
- 更关键的是：即使把默认程序切到 lorune，原来的 lorune 不读取命令行参数，也不做单实例转发；从文件卡片启动只会打开上次的文档。

因此分两步：先注册关联并用支持 `UserChoiceLatest` 的 PS-SFTA 切换当前用户默认，再给 lorune 补上文件参数与单实例处理。

## 2. Lorune 源码改动

| 文件 | 改动 |
| --- | --- |
| `src-tauri/Cargo.toml` | 新增依赖 `tauri-plugin-single-instance = "2"`（本次解析到 2.5.5）。 |
| `src-tauri/src/lib.rs` | 新增 `first_existing_file(args)`：取第一个存在且为文件的参数；新增 `#[tauri::command] startup_file()` 从 `std::env::args_os().skip(1)` 读取；在 builder 最前面注册 `tauri_plugin_single_instance`：第二次启动时把首个存在的文件通过 `app.emit("lorune:open-file", path)` 转发，并 `unminimize/show/set_focus` 主窗口；在 `invoke_handler` 注册 `startup_file`。 |
| `src/lib/api.ts` | 新增 `getStartupFile()`（`invoke<string | null>('startup_file')`）与 `listenOpenFile(handler)`（监听 `lorune:open-file`）。 |
| `src/lib/utils/paths.ts` | 新增 `sameFilePath`（忽略大小写/斜杠/`\\?\` 前缀）、`parentPathOf`（盘符根、UNC、POSIX 根）、`findFileNodeByPath`（跨工作区树按绝对路径查找）。 |
| `src/lib/state/app.svelte.ts` | 新增 `openPathFromOs(rawPath)`：已打开的文档直接激活（默认阅读态）；否则在当前树里找节点；找不到就把它的父目录 `addWorkspacePaths([parent])` 后重找；再走既有 `openFile(node)`。路径围栏与文件读写命令未改。 |
| `src/App.svelte` | 启动时先 `restoreSession()`，再 `getStartupFile()` → `app.openPathFromOs(...)`；挂载时 `listenOpenFile` → `openPathFromOs`，卸载时取消监听；非 Tauri 预览跳过。 |
| `tests/multi-workspace.test.ts` | 新增 3 项：Windows 路径比较（大小写、斜杠、`\\?\`）、父目录计算（盘符根/嵌套/POSIX）、`findFileNodeByPath`（含 `\\?\` 真实节点形状）。总前端测试 57 → **60**。 |
| `scripts/capture_ui.mjs` | 模拟 IPC 的 switch 增加 `case 'startup_file': return null;`；不影响 16 张截图。 |

行为说明：

- 冷启动：Windows 把 `"C:\…\note.md"` 作为 argv 传入；前端恢复上次会话后，把目标文件加成新标签并切到阅读态；若是工作区外文件，会把它所在目录自动加入工作区（例如本轮打开的 `…\lorune\源码\docs`）。已有 `.md` 打开仍默认阅读态。
- 已有实例再收到文件：单实例插件吞掉第二次进程，发出 `lorune:open-file`；已有窗口被唤起，目标文件激活/新建为标签，当前窗口状态保留。第二轮实测 PID 保持不变（49400）、只新增一个标签。
- 只处理第一个存在的文件参数；多选多个文件不在此轮范围。事件通道和启动参数都只走本机 Tauri 内部，不扩大文件系统权限：读/写仍要目标位于已登记工作区根内，因此工作区外文件用「自动加入父目录」来满足既有围栏，而不是绕过围栏。

## 3. Windows 关联与默认程序

材料与备份放在仓库外的 `D:\pyy\个人项目\lorune\dsh-md-default\`（说明见该目录的 `README.md`）：

- `backup/fileexts-md.reg`、`backup/classes-md.reg`、`backup/registered-applications.reg`：改动前的注册表导出。
- `tools/SFTA.ps1`：`Adebiisi/PS-SFTA`（支持 `UserChoiceLatest`），SHA-256 `05fceb10306189a733ba2c9a350be96e9454dc9d24efdba68c35b8cf0e1649eb`。

写入内容（当前用户 `HKCU`）：

- `HKCU\Software\Classes\Lorune.Markdown`：默认「Markdown 文档」、`FriendlyAppName=lorune`、`DefaultIcon="D:\软件安装\安装目录\lorune\lorune.exe",0`、`shell\open\command="D:\软件安装\安装目录\lorune\lorune.exe" "%1"`。
- `HKCU\Software\Classes\.md\OpenWithProgids` 加入 `Lorune.Markdown`。
- `HKCU\Software\Lorune\Capabilities` 写 `ApplicationName`、`ApplicationDescription`、`ApplicationIcon`、`FileAssociations\.md=Lorune.Markdown`；`HKCU\Software\RegisteredApplications` 加入 `Lorune=Software\Lorune\Capabilities`。
- 用 `SFTA.ps1 Set-FTA -ProgId 'Lorune.Markdown' -Extension '.md'` 写入 `UserChoiceLatest`（ProgId=`Lorune.Markdown`、Hash=`3J06lIuRxz8=`）与兼容的 `UserChoice`（ProgId=`Lorune.Markdown`、Hash=`IOyZP5yfvxA=`）。此前 `Get-FTA .md` 返回 `Applications\msedge.exe`，此后返回 `Lorune.Markdown`。
- 没有改 Edge 的安装；`Microsoft Edge` 仍由 `SHAssocEnumHandlers` 枚举出来，在 DSH 菜单中作为非默认第二项。`OpenWithProgids` 里其他既有 App（VSCode、dd-doc、Xmind、motty、WorkBuddy、AppX 等）也原样保留。

DSH 不需要重启：改动后第一次重新打开「更多打开方式」时列表缓存还是旧的（仍显示 Edge 默认），再次打开后刷新为 `lorune（默认）`、`Microsoft Edge`；文件卡片主按钮变为「用 lorune 打开」。证据：[`benchmarks/dsh-20261227-openwith-default-lorune.webp`](../benchmarks/dsh-20261227-openwith-default-lorune.webp)。

## 4. 实测

所有实测在 Windows 11 26H2 x64、WebView2 上，安装版路径 `D:\软件安装\安装目录\lorune\lorune.exe`。

| 场景 | 结果 | 证据 |
| --- | --- | --- |
| DSH 更多打开方式菜单 | 主按钮 `用 lorune 打开`；菜单项 `lorune（默认）`、`Microsoft Edge` | `dsh-20261227-openwith-default-lorune.webp` |
| 冷启动 + 文件参数（安装版） | 在无 lorune 进程时 `Start-Process docs\13-原生标题栏随主题变白.md` 走默认关联：PID 49400，命令行 `"…\lorune.exe" "…\13-…md"`；恢复原工作区并自动加入 `源码\docs`（2 文件夹 916 文件）；标签 `README.md`、`13-…md`，13 选中；阅读=true、写作=false，正文可见；标题 `13 · 原生标题栏随主题变白` | `native-20261227-openfile-installed-13.webp`；[`native-20261227-openfile-report.json`](../benchmarks/native-20261227-openfile-report.json) |
| 已开着再次打开另一 md（安装版） | `Start-Process docs\12-阅读版心留白优化.md` 后 PID 仍只有 49400；标签变 3 个：`README.md`、`13-…md`、`12-…md`，12 选中且为阅读态；无第二窗口 | `native-20261227-openfile-second-instance-12.webp` |
| DSH 卡片点「用 lorune 打开」（安装版） | 先开着 Lorune（此时选中 12），在 DSH 点主按钮后仍是同一窗口、同一 PID；选中切到已打开的 13 标签并提示「已载入磁盘上的新版本」，不新增窗口；此时工作区 2 文件夹 917 文件（docs/14 已生成） | `native-20261227-openfile-dsh-click-13.webp` |
| dev 首轮单实例验证 | 第二个 `target\debug\lorune.exe` 带 13 md 启动的进程退出码 0；CDP 页面标题/active 变为 13；标签 `ZD1679536895415_建店参数提取.md`、`13-…md`，阅读态、2 文件夹 916 文件、toast 空 | `benchmarks/native-20261227-openfile-13.png` |
| `npm run check` | **0 errors / 0 warnings** | `benchmarks/check-20261227-openfile.txt` |
| `npm test` | **7 个文件、60 项通过** | `benchmarks/frontend-tests-20261227-openfile.txt` |
| `cargo fmt --check` | 通过 | `benchmarks/cargo-fmt-20261227-openfile.txt` |
| `cargo clippy --all-targets -- -D warnings` | 通过（0.60s，已缓存） | `benchmarks/cargo-clippy-20261227-openfile.txt` |
| `cargo test` | **28 passed；0 failed** | `benchmarks/cargo-test-20261227-openfile.txt` |

重新打包与安装：

- 命令：`npm run tauri -- build --bundles nsis --no-sign`（沿用 gh-proxy 镜像）；日志 `benchmarks/windows-release-build-20261227-openfile.txt`。
- Vite：**1,739 modules，1.52 s**；入口 JS `147.79 kB（gzip 50.46 kB）`，入口 CSS `45.96 kB（gzip 8.88 kB）`；编辑器/阅读器懒加载 chunk 与上一版相同（EditorPane gzip 382.07 kB、MarkdownView gzip 243.22 kB）；仍有 >500 kB 懒加载提示。
- Rust release 编译：**1m 40s**（首次加入 single-instance 的编译）。
- NSIS 安装包：**6,185,897 字节（5.90 MiB）**，SHA-256 `c61e73f9dbb87bbc47c1e9b30c989d45e3976678d01ab29178827052e4c0abb9`；已替换 `releases/lorune-0.2.0-windows-x64-setup.exe` 并更新 `releases/SHA256SUMS`（旧 `b34f92…964ef` 作废）。
- 静默覆盖安装 `/S` 退出码 0；安装版 `lorune.exe` 16,231,936 字节，SHA-256 `d6a41d76ceb95ec0e8168154a4a7fbe68c295cb6d11c75f7360e0b3d94595a03`；`target/release/lorune.exe` 16,231,936 字节，SHA-256 `99ad03b0dba26788a582b7c06438877cf2611cd4eaa4659fb17044c7b0da60b7`。

## 5. 边界与回退

- 这是**当前 Windows 用户的系统级 `.md` 默认程序**，对所有程序生效，不只 DSH。DSH 没有可以只影响它自己的「首选软件」配置；本轮没有改 DSH 文件。要只让 DSH 改变打开方式，只能在它菜单里逐次选。
- 回退：设置 → 应用 → 默认应用 → 按文件类型选择默认值 → `.md` → Microsoft Edge；或 `powershell -ExecutionPolicy Bypass -File D:\pyy\个人项目\lorune\dsh-md-default\tools\SFTA.ps1 Set-FTA -ProgId 'Applications\msedge.exe' -Extension '.md'`。若不再使用 lorune，可删除 `HKCU\Software\Classes\Lorune.Markdown`、`HKCU\Software\Lorune`、`RegisteredApplications` 下的 `Lorune` 值，或导入 `backup\*.reg`。lorune 的卸载程序不会自动清理这些关联项。
- 关联命令硬编码了安装路径 `D:\软件安装\安装目录\lorune\lorune.exe`；若以后安装到别处，需重新注册/改 command。DSH 菜单刷新有缓存，修改默认程序后需重新打开菜单（必要时重启 DSH）。
- 工作区外文件会自动把其父目录加入工作区并持久化；若父目录很大（例如磁盘根或含 `node_modules` 的项目根），首次加入会花时间扫描文件树。本轮打开 `docs` 子目录只新增 13 个 md 文件。
- 只支持单个文件参数；多文件/文件夹参数未处理。只测 Windows 11 x64；未测 macOS/Linux、Windows 10/ARM64。安装包仍未签名。DeepSeek Harness 版本：`C:\Users\13757\.dsh\profiles\desktop` 当前 profile；没有修改 DSH 安装内容。
- 本轮未重跑浏览器 UI 截图/E2E（无样式改动；`capture_ui` 仅增加 `startup_file` mock 返回 null）；沿用 13 的 16 场景和 7 条 E2E 结果。`cargo test` 的 28 项为 Windows 可编译项（README 的 29 项是 macOS 口径）。
- 测试后留在界面里的真实状态：lorune 安装版当前选中 `13-原生标题栏随主题变白.md`（阅读态），标签含 README、13、12；工作区保留原三平台建店及新增的 `源码\docs`（917 个文件）。这是实测的正常结果，不是数据损坏。

## 6. 复现

```powershell
# 1) 关联（已执行；当前用户）
powershell -ExecutionPolicy Bypass -File 'D:\pyy\个人项目\lorune\dsh-md-default\tools\SFTA.ps1' Get-FTA -Extension '.md'
powershell -ExecutionPolicy Bypass -File 'D:\pyy\个人项目\lorune\dsh-md-default\tools\SFTA.ps1' Set-FTA -ProgId 'Lorune.Markdown' -Extension '.md'

# 2) 验证（已执行）
npm run check
npm test
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml

# 3) 从默认关联冷启动（已执行）
Start-Process 'D:\pyy\个人项目\lorune\源码\docs\13-原生标题栏随主题变白.md'
# 已开着再开第二个 md（单实例转发）
Start-Process 'D:\pyy\个人项目\lorune\源码\docs\12-阅读版心留白优化.md'
```
