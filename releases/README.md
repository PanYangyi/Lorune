# lorune v0.2.0 本地构建

本目录包含 2026-12-23 在 Apple Silicon Mac（macOS 26.2）上完成品牌统一并重建的客户端（v0.2：文件监听、完整文件管理、本地图片与高级 Markdown）：

- `lorune-0.2.0-macos-arm64.zip`：推荐用于本机试用的压缩包（**7.10 MiB**，7,449,239 字节；校验和见 `SHA256SUMS`）。
- `macos-arm64/lorune.app`：未压缩的应用包（17.05 MiB）。

## 打开方式

1. 解压 **整个** `.app`，不要只拖出里面的可执行文件。zip 可用系统“归档实用工具”或 `ditto -x -k` 解压。
2. 首次打开若被 Gatekeeper 拦截：在 Finder 中右键应用 →「打开」，再确认；或到「系统设置 → 隐私与安全性」中选择仍要打开。
3. 打开后点击「打开文件夹」可一次选择多个目录；也可以继续用侧栏的「添加文件夹」把它们加进来。例如同时选中 `examples/示例工作区` 和 `examples/资料库`：两棵树会按组同时显示，不需要切换工作区。
4. 打开《高级排版.md》并切到阅读视图，可查看 KaTeX 公式、脚注、本地图片和 Mermaid 流程图。文件树支持新建文件夹、重命名、跨工作区移动和移入系统废纸篓；系统文件监听会在其他程序修改文件后刷新树与当前文档。

## 重要限制

- **仅 macOS arm64**（Apple Silicon），在本机 macOS 26.2 上构建；未在旧版 macOS、Intel Mac、Windows 或 Linux 验证，也没有这些平台的安装包。
- **未签名、未公证**。这是本地开发发布物，不是面向公开分发的正式版本。
- 没有真实 AI 服务 Key 联调记录。AI 设置、流式协议和“先 diff 后应用”流程已实现；Rust 已用本机回环 HTTP 验证 OpenAI/Anthropic 基本协议，前端有 27 项提案规则/审批状态测试，但首次使用请以你的服务商实际返回为准。详见 `docs/04-AI链路验证与安全说明.md`。
- 没有在原生窗口内完成自动点击验证。`design/screenshots/` 的截图与文件管理 E2E 来自镜像前端 + 模拟命令层的浏览器 QA；发布应用只做了进程级启动 smoke。Rust 命令层另有真实文件系统与 Tauri IPC 分发测试。
- 内存口径：2026-12-23 品牌统一版 release 空载 5 秒单次采样，主进程与 3 个 WebKit 辅助进程 RSS 合计约 **208.0 MiB**（未去重共享页，不是首帧时间；主进程 95 ms 可见，首个 WebKit helper 331 ms 可见）；此前四次为 237.7 / 250.4 / 205.8 / 203.7 MiB。系统 WebView 是内存主要来源；若需要 100 MiB 以内的超轻量编辑器，这个技术路线的实际占用不达标。详见 `docs/03-质量验证与性能报告.md`。
- 自动化验证状态（2026-12-23）：前端 **47 项**测试（5 个文件）、Rust **29 项**测试通过，`svelte-check` 0 errors / 0 warnings；**9 张**界面截图见 `design/screenshots/`，文件管理 Playwright E2E 通过（7 条检查、0 页面错误）。这些仍不是原生窗口交互自动化。品牌统一细节见 `docs/07-品牌统一为lorune.md`。

## 从源码验证与重建

```bash
npm install
npm run check && npm test
(cd src-tauri && cargo test)
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings)
npm run tauri build -- --bundles app --no-sign

# 浏览器 UI QA（需要先 npm run preview -- --host 127.0.0.1 --port 4173）
node scripts/capture_ui.mjs
node scripts/test_file_management_ui.mjs
```

完整的测试、构建日志、前端体积和进程 smoke 原始记录在仓库根目录的 `benchmarks/`；验证报告在 `docs/03-质量验证与性能报告.md`，品牌统一说明见 `docs/07-品牌统一为lorune.md`，上一轮功能说明见 `docs/06-文件系统与高级Markdown增强.md`。
