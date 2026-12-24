# dsh-float-chat（DSH Desktop 0.3 修改版）

把 DeepSeek Harness（DSH）里的对话变成一个**独立的、可置顶的 Windows 桌面悬浮窗**，可以压在浏览器、编辑器等其他应用之上。
本仓库是在社区插件 [`cyh3436332528/dsh-float-chat`](https://github.com/cyh3436332528/dsh-float-chat) 0.4.0（MIT）的基础上做的本地修改版，适配 **DSH Desktop 0.3.0-rc.5**。

> 原版作者：cyh3436332528。上游说明保存在 [`README.upstream.md`](./README.upstream.md)（英文版 [`README.upstream.en.md`](./README.upstream.en.md)）。修改明细见 [`MODIFICATIONS.md`](./MODIFICATIONS.md)。

## 功能

- **独立置顶浮窗**：WinForms + WebView2 原生窗口，可置顶、拖拽、缩放、记忆位置与大小、调节不透明度、浅色/深色/跟随 DSH/跟随 Windows 四种外观；DSH 主窗口最小化后浮窗仍在。
- **侧对话**：在浮窗里开的对话是一个独立的普通会话，和开启浮窗时的主对话在**同一个工作区**，会出现在左侧会话列表里，不会把内容写进主对话。
- **文件和图片**：点输入框左侧的 📎 选择任意文件/图片，或者直接 `Ctrl+V` 粘贴、把文件拖进浮窗；草稿栏带缩略图/文件名/大小，可移除；消息气泡里显示图片缩略图（点击放大，Esc 关闭）和文件胶囊；只发附件不写文字也可以发。
- **干净的 Markdown + 数学公式排版**：标题、加粗/斜体、列表、引用、GFM 表格、链接、代码块（带语言标签）以及 `$…$` / `$$…$$` 公式（希腊字母、上下标、`\frac`、`\sqrt`、`\sum`、`\int`、`\text`、`\mathbf` 等常见 LaTeX）。流式生成时也会实时排版。
- **历史与即用即焚**：浮窗左上角下拉切换历史对话，`＋` 新开对话；「即用即焚」开启后关闭窗口会尝试删除当前对话（依赖 `dsh-plugin-session-purge` 插件，未安装时可能不生效）。
- **设置页**：DSH 设置 →「悬浮窗」。

## 改了什么（相对上游 0.4.0）

上游 0.4.0 在 DSH Desktop 0.3.x 上会遇到多处不兼容，本版本已修复/增强：

1. 桌面端 `location.origin` 是 `dsh-app://app`，原 `loopbackOrigin()` 必拒绝 → 回退到宿主自己的回环地址；并补了 `window/dsh-float-window.exe.config` 的 WebView2 程序集探测路径，否则窗口进程会静默崩溃。
2. 原版调用 `connection.authenticatedUrl()` 取登录链接，DSH 0.3 已移除该接口 → 改用官方 `webserver/entry-url` 事件（与远程连接设置里的登录链接同一机制）。
3. 原版调用的 `/sidebar/api/sidechat.*` 在 DSH 0.3 的 dsh-better-sidebar 0.36 中不存在 → 新增 `/dsh-float-chat/api/*` 宿主桥接，直接驱动核心 `sessionController`（建会话、发消息、读事件、读附件）。
4. 浮窗新开对话改为 `sessionController.create()` 建独立普通会话并加入主对话所在工作区（不再 fork，避免 DSH 禁止 side 嵌套 side 的限制）。
5. 浮窗支持上传文件/图片（走 DSH 官方 `/api/session/uploadFileBinary` 与 prompt 附件 receipt）。
6. 回答渲染重写：Markdown + 轻量 LaTeX；流式输出按快照更新，避免 700ms 轮询造成的重复文字。

## 安装

要求：**Windows 10/11 + DSH Desktop 0.3.0-rc.5**（WebView2 Runtime；Win11 自带）。仅桌面版可用，Web 版 / macOS / Linux 不支持；其它 DSH 版本未验证。

### 从 GitHub 安装

```powershell
dsh plugin --profile desktop add github:Pikaqiu-mikufans/dsh-float-window
```

或者下载 Release 里的 `dsh-float-chat-0.4.1-mod.1.tgz`：

```powershell
dsh plugin --profile desktop add "C:\路径\dsh-float-chat-0.4.1-mod.1.tgz"
```

也可以下载本仓库 zip 解压后按目录安装：

```powershell
dsh plugin --profile desktop add "D:\dsh-float-chat"
```

若之前装过原版 `dsh-float-chat`，先卸载再装：

```powershell
dsh plugin --profile desktop remove dsh-float-chat
```

安装后**完全退出 DeepSeek Harness 桌面端（含托盘进程）再重新打开**，进入任意会话，点输入框右侧的「浮窗」即可。

## 使用提示

- Enter 发送、Shift+Enter 换行。
- 点 📎 选文件/图片，或 `Ctrl+V` 粘贴图片/文件，或把文件拖进浮窗；发送时自动上传并作为附件进入消息。
- 图片仅 png/jpeg/webp/gif 会走 DSH 的图片规范化；其他图片（如 bmp/svg）和普通文件按普通文件附件处理。当前模型不支持图片输入时，DSH 会拒绝并提示。
- 浮窗会把登录 Cookie、窗口缓存等存在插件目录的 `window\webview-data\`，日志写在 `window\window-log.txt`。**不要把这些文件提交、打包或发给别人。**

## 已知限制

- 仅 Windows 桌面版；依赖 DSH 0.3.0-rc.5 的 `sessionController` / `fileUploads` 等内部服务，DSH 升级后可能需要适配。
- 基于上游 0.4.0 早期代码做修改；上游 README 里描述的“读取/删除会话列表”相关细节（如即用即焚、父会话标题）依赖未安装的 `dsh-plugin-session-purge`，可能退化但不影响对话。
- 复杂 LaTeX 环境（`\begin{matrix}`、多行对齐等）不支持，会退化为等宽原文显示。
- 未做自动化端到端 UI 测试，只有离线的桥接逻辑测试与 Markdown 渲染测试（见开发说明）。

## 开发 / 验证

仓库根目录即 npm 分发包：`plugin/` 是宿主与页面半边，`window/` 是 WinForms + WebView2 原生窗口（含已编译好的 exe、DLL 与 C# 源码）。

离线测试脚本（不依赖 DSH 运行时）：

- `tests/test-bridge.mjs`：用假的 `sessionController` 验证 `/dsh-float-chat/api/*` 桥接（建会话、历史边界、附件 receipt、live 快照、attachment 等）。
- `tests/render-test.mjs`：用极简 DOM stub 验证 Markdown + 数学公式渲染输出。

```powershell
node tests/test-bridge.mjs
node tests/render-test.mjs
```

（测试脚本里的插件路径当前写死为开发机的 `C:/Users/13918/.dsh/profiles/desktop/node_modules/dsh-float-chat/...`，运行前改成你本机安装路径，或把仓库放在该位置。）

## 许可与致谢

基于 [`cyh3436332528/dsh-float-chat`](https://github.com/cyh3436332528/dsh-float-chat)（MIT）修改，遵循 MIT License；原版权归上游贡献者所有，修改部分同样以 MIT 发布。

特别感谢上游作者以及 DSH 社区。
