# 07 · 品牌统一为 lorune

> 日期：2026-12-23。对应版本：lorune **v0.2.0**（macOS arm64）。本轮只统一品牌、图标、发布物与相关验证记录，不改变编辑器功能；对应远端仓库为 `git@github.com:PanYangyi/Lorune.git`。
>
> **2026-12-24 追加**：品牌标记已按用户选定的 A「月点 L.」改为白底黑字，并移到左侧文件栏顶部；图标与截图已重做，详见 [08-白底黑字标识与侧栏落位.md](08-白底黑字标识与侧栏落位.md)。同日晚些时候的编辑体验修复、代码/图片/模型列表增强见 [10-编辑体验与模型列表修复.md](10-编辑体验与模型列表修复.md)，可调面板、阅读留白、原生标题栏与 `.md` 默认关联依次见 [11](11-可调面板与彩色语法高亮.md)–[14](14-Windows默认打开md为lorune.md)（2026-12-27 最新安装包 `c61e73…0abb9`）。本文关于黑色铭牌图标、9 张截图与 45.27 KiB 等记录为 2026-12-23 当时状态。

## 1. 改名范围

项目目录、前端包、Rust 包、Tauri 配置、界面文案、示例资料、文档、截图、图标和本地发布包现已统一使用 **lorune**（界面与产品名全小写）。

| 项目 | 改名后的值 |
| --- | --- |
| 工作目录中的源码文件夹 | `lorune/` |
| npm 包 / Cargo 包 | `lorune` / `lorune` |
| Rust 库名与可执行文件名 | `lorune_lib` / `lorune` |
| 界面产品名、安装包名 | `lorune` / `macos-arm64/lorune.app` |
| Tauri identifier | `com.lorune.editor` |
| 发布压缩包 | `releases/lorune-0.2.0-macos-arm64.zip` |
| 编辑器组件 | `src/lib/editor/LoruneEditor.svelte` |
| 图标原稿与示例图片 | `design/lorune-icon-1024.png`、`examples/示例工作区/图片/lorune.png` |
| 测试脚本环境变量 | `LORUNE_URL` |

源代码、测试、示例与文档里的旧品牌字样已全部清理；`git grep -i` 在文本文件中无旧名命中。发布包内的二进制路径与 `Info.plist` 也已随之更新：`CFBundleName=lorune`、`CFBundleIdentifier=com.lorune.editor`、`CFBundleShortVersionString=0.2.0`。

本地存储命名空间也统一为 `lorune.*`：`lorune.preferences.v1`、`lorune.workspaces.v1`、`lorune.lastDocument.v1`、`lorune.lastWorkspace.v1`、`lorune.ai.providers.v1`、`lorune.ai.active.v1`；系统钥匙串服务名为 `com.lorune.editor`，AI 对话存在 `lorune.chat.v1` 命名空间。

**升级边界**：改名前的 v0.2.0 构建只用于本地验证，没有公开发布。本轮没有保留旧标识符的兼容读取；如果之前在本机跑过旧构建并配置过文件夹或 API Key，新名称下需要重新添加文件夹并在设置中重新填写 Key。已有的磁盘 Markdown/TXT/JSON 文件不受影响。

## 2. 黑白图标

`scripts/generate_icon.py` 重写后生成一枚与黑白阅读界面同语言的字标：浅灰圆角纸底、细描边、黑色圆角铭牌，白色衬线小写 **lorune**，下方一条短横线与圆点。没有彩色像素，缩小到 32 px 仍保留清晰的黑色铭牌轮廓。

```bash
# 需要的 Python 环境含 Pillow
python3 scripts/generate_icon.py
npx tauri icon design/lorune-icon-1024.png
```

- 1024 px 原稿：`design/lorune-icon-1024.png`
- 全套平台图标：`src-tauri/icons/`（含 macOS `icon.icns`、Windows `icon.ico`、PNG 与移动端图标）
- 网页 favicon：`public/favicon.png`（128 px）
- 示例文档里的图片：`examples/示例工作区/图片/lorune.png`
- 9 张界面 QA 截图已用改名后的界面和示例重新生成，分布在 `design/screenshots/`；截图中已无旧名称。

## 3. 改名后复验（2026-12-23）

| 项目 | 结果 |
| --- | --- |
| `npm run check` | 0 errors，0 warnings |
| 前端 Vitest | 5 个文件，47 项通过 |
| Rust `cargo fmt --check` | 通过 |
| Rust `cargo clippy --all-targets -- -D warnings` | 通过 |
| Rust `cargo test` | 29 项通过（AI 12 + workspace 15 + watcher 2） |
| `npm run build` | 通过；1615 个模块，Vite 仍提示部分懒加载 chunk 超过 500 kB |
| 文件管理 Playwright E2E | 7 条检查通过，0 个页面错误 |
| 界面截图 QA | 9 张，双工作区与 10 个文件；控制台 0 错误 |
| Tauri release 构建 | 成功；`npm run tauri build -- --bundles app --no-sign`；release 编译 24.48 秒，Tauri 报告 `.app` 17.04 MiB |
| 发布包实测 | `du -sk` 17456 KiB ≈ **17.05 MiB**；zip **7,449,239 字节 ≈ 7.10 MiB**，3 个文件；`testzip()` 与 `ditto -x -k` 解压验证通过 |
| 入口 JS / CSS | **45.27 KiB gzip** / **8.11 KiB gzip**（全部资源仍按需加载；编辑器 chunk 183.68 KiB gzip，阅读器 chunk 231.85 KiB gzip） |

release 进程级 smoke（单次、空载、构建缓存已热，不是首帧时间）：`open -g -n` 到主进程可见 **95 ms**，首个新 WebKit 辅助进程可见 **331 ms**；5 s 后主进程 111,584 KiB + GPU 38,640 KiB + Networking 15,536 KiB + WebContent 47,200 KiB，合计 212,960 KiB ≈ **208.0 MiB**（未去重，不能当作物理内存精确值）。机器上当时已有两组其他 WebKit 服务进程，未计入本次新增的四个进程。

校验和见 [`releases/SHA256SUMS`](../releases/SHA256SUMS)：

```text
8cd5f825692a42607a364c72034894558209cc1bfdeacb9aef72f02e366364fc  lorune-0.2.0-macos-arm64.zip
bee822394f75cdf8df8aaa4ecf96de020ed427e58bb56be43577a2ced1c688a7  macos-arm64/lorune.app/Contents/MacOS/lorune
```

原始输出与历史记录仍保存在 [`benchmarks/`](../benchmarks/)；本轮的原生 smoke 记录为 [`native-release-smoke-20261223.txt`](../benchmarks/native-release-smoke-20261223.txt)。此前关于功能、安全和性能的口径不变：仅 macOS arm64 本机构建，未签名/未公证；真实云端 AI Key 联调、原生窗口内自动点击、Windows/Linux 真机与首帧冷启动时间仍未验证。

## 4. 发布与后续

- 未压缩应用位于 [`releases/macos-arm64/lorune.app`](../releases/macos-arm64/lorune.app)；压缩包位于 [`releases/lorune-0.2.0-macos-arm64.zip`](../releases/lorune-0.2.0-macos-arm64.zip)。
- zip 内三个文件使用 ASCII 路径，避免大小写/编码问题；保留了 Unix 可执行权限，解压后 `Contents/MacOS/lorune` 可直接运行。
- 旧名称的 release 文件已被新构建替换。文档中的历史数据以各报告日期为准；当前发布物的最新数据以本文和 [03-质量验证与性能报告.md](03-质量验证与性能报告.md) 顶部补记、[README.md](../README.md) 为准。
- 改动的源码提交到 main 并推送至 `git@github.com:PanYangyi/Lorune.git`，验证方式见交付回复。
