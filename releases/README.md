# 简墨 v0.1.0 本地构建

本目录包含 2026-12-20 在 Apple Silicon Mac（macOS 26.2）上构建的客户端（黑白视觉 + 多文件夹工作区改版）：

- `简墨-0.1.0-macos-arm64.zip`：推荐用于本机试用的压缩包（5.40 MiB；校验和见 `SHA256SUMS`）。
- `macos-arm64/简墨.app`：未压缩的应用包（15.11 MiB）。

## 打开方式

1. 解压 **整个** `.app`，不要只拖出里面的可执行文件。zip 可用系统“归档实用工具”或 `ditto -x -k` 解压。
2. 首次打开若被 Gatekeeper 拦截：在 Finder 中右键应用 →「打开」，再确认；或到「系统设置 → 隐私与安全性」中选择仍要打开。
3. 打开后点击「打开文件夹」可一次选择多个目录；也可以继续用侧栏的「添加文件夹」把它们加进来。例如同时选中 `examples/示例工作区` 和 `examples/资料库`：两棵树会按组同时显示，不需要切换工作区。

## 重要限制

- **仅 macOS arm64**（Apple Silicon），在本机 macOS 26.2 上构建；未在旧版 macOS、Intel Mac、Windows 或 Linux 验证，也没有这些平台的安装包。
- **未签名、未公证**。这是本地开发发布物，不是面向公开分发的正式版本。
- 没有真实 AI 服务 Key 联调记录。AI 设置、流式协议和“先 diff 后应用”流程已实现；Rust 已用本机回环 HTTP 验证 OpenAI/Anthropic 基本协议，前端有 27 项提案规则/审批状态测试，但首次使用请以你的服务商实际返回为准。详见 `docs/04-AI链路验证与安全说明.md`。
- 没有在原生窗口内完成自动点击验证。`design/screenshots/` 的截图来自镜像前端 + 模拟命令层的 UI QA；发布应用只做了进程级启动 smoke。
- 内存口径：三次 release 空载 5 秒采样中，主进程与 3 个 WebKit 辅助进程 RSS 合计约 237.7 / 250.4 / 205.8 MiB（未去重共享页）；最新一次对应本目录的重建版本。系统 WebView 是内存主要来源；若需要 100 MiB 以内的超轻量编辑器，这个技术路线的实际占用不达标。详见 `docs/03-质量验证与性能报告.md`。
- 自动化验证状态：前端 42 项测试、Rust 22 项测试通过，`svelte-check` 0 errors / 0 warnings；7 张界面截图见 `design/screenshots/`。这些仍不是原生窗口交互自动化。

## 从源码验证与重建

```bash
npm install
npm run check && npm test
(cd src-tauri && cargo check && cargo test)
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings)
npm run tauri build -- --bundles app --no-sign
```

完整的测试、构建日志、前端体积和进程 smoke 原始记录在仓库根目录的 `benchmarks/`；验证报告在 `docs/03-质量验证与性能报告.md`。
