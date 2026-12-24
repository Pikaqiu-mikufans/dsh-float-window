# dsh-float-chat 0.4.0 在 DSH Desktop 0.3.0-rc.5 上的本地修复

插件：cyh3436332528/dsh-float-chat @ 40180cc（0.4.0），安装在
`~/.dsh/profiles/desktop/node_modules/dsh-float-chat`。

本目录保存了修好的 `host.js` 和 `dsh-float-window.exe.config` 副本。
插件重装/更新会覆盖本机改动，届时把这两个文件拷回对应位置：
- `host.js` → `.../dsh-float-chat/plugin/host.js`
- `dsh-float-window.exe.config` → `.../dsh-float-chat/window/dsh-float-window.exe.config`

然后完全退出并重启 DSH Desktop。

## 修复一：`loopback origin required`（上游 issue #1 / PR #2）

DSH Desktop 外壳的主窗口用自定义协议 `dsh-app://app/` 加载，页面的
`location.origin` 是 `dsh-app://app`，而插件的 `loopbackOrigin()` 只接受
http/https 的 127.0.0.1 / localhost / ::1，于是必返回 400。

改动（`plugin/host.js`）：
- 新增 `selfLoopbackOrigin(ctx)`：用 `ctx.webServer.port` 拼出 `http://127.0.0.1:<port>`。
- `open` 路由：`const origin = loopbackOrigin(body.origin) ?? selfLoopbackOrigin(ctx)`。
- 白名单没有放开：非回环的 `body.origin` 仍被拒，只是回退到宿主自己的回环地址。

## 修复二：窗口 exe 缺少 WebView2 程序集探测配置

`window/lib/` 里有三个 WebView2 DLL，但缺 `dsh-float-window.exe.config`；
CLR 默认只在 exe 同目录找程序集，窗口进程会以 `FileNotFoundException` 静默崩溃（只写进
`window/window-log.txt`）。

改动：新增 `window/dsh-float-window.exe.config`，里面是 `<probing privatePath="lib" />`。

## 修复三（0.3.0-rc.5 新增不兼容）：`connection service unavailable`

`dsh-float-chat` 0.4.0 依赖旧接口 `connection.authenticatedUrl(...)`。DSH 0.3.0-rc.5 把
`authenticatedUrl` 从 connection 服务移除，改由 `@deepseek-ai/dsh-host-authentication-token`
通过 `webserver/entry-url` 事件发布带 `token` 的登录入口（`dsh-client-remote-connection`
的 `tokenLoginUrl()` 与 `dsh-web-app` 都走这个事件）。

改动（`plugin/host.js`）：新增 `authenticatedEntryUrl(ctx, origin)`：
1. 若旧接口 `ctx.get('connection').authenticatedUrl` 还在，直接用它（兼容旧版 DSH）；
2. 否则 `ctx.emit(ctx.webServer, 'webserver/entry-url', '${origin}/', entries)`，从
   entries 中挑出同 origin、同 path、恰好一个非空 `token` 参数的 URL；
3. 拿不到则返回 500 `authenticated entry url unavailable`。

`open` 路由改用这个 URL 启动浮窗进程。

## 修复四：恢复浮窗侧对话 + 附件（文件 / 图片）

原版页面调用 `/sidebar/api/sidechat.*`，但 DSH 0.3.0-rc.5 里的 dsh-better-sidebar 0.36.0 并不提供这些方法（实际会 404），所以侧对话本身也是不通的。本次改动：

- `host.js` 新增 `/dsh-float-chat/api/*` 桥接路由，直接驱动 core 的 `sessionController`：
  - `sidechat.start` → `sessionController.fork({ sessionId, origin: 'side' })`（装了官方 sidechat 插件时优先用 `sidechat.fork`），创建侧边子会话；
  - `sidechat.events` → 用 `sessionController.events` 读历史，并监听 `session/event`、`agent/assistant-stream` 拿增量和流式输出；回放从子会话最后一个 `session/end-seed` 分叉边界开始；
  - `sidechat.prompt` → `sessionController.prompt({ requestId, sessionId, mode: 'queue', content })`，content 为文本 + 每个附件的 `{ type: 'file', receiptId }`；
  - `sidechat.info` → `sessionController.state` 的 `running`；
  - `sidechat.attachment` → `sessionController.attachment({ sessionId, attachment })`，把历史图片读成 data URL 显示。
- `float.html`：
  - 输入框旁新增回形针按钮（选择任意文件/图片）、Ctrl+V 粘贴图片/文件、拖放文件到窗口；草稿栏显示缩略图/文件名/大小并可移除，一条消息最多 10 个附件。
  - 发送时把附件原始字节 POST 到 DSH 自带的 `/api/session/uploadFileBinary?sessionId=…&name=…[&mediaType=image/png]`（`content-type: application/octet-stream`），拿到 `receiptId` 随 prompt 发送。图片按 png/jpeg/webp/gif 走 `mediaType` 做规范化；其他图片或文件按普通文件处理。
  - 气泡里显示图片缩略图（点击放大，Esc 关闭）和文件胶囊；只发附件不写文字也能发；发送失败会恢复文字与草稿。

`float.html.before-attachments` 是加附件前的原页备份；`test-bridge.mjs` 是桥接逻辑的离线测试（假 sessionController）。

## 修复五：悬浮窗截图按钮

`float.html` 输入框旁新增「截图」按钮（取景框图标）：

- 点击后调用 WebView2/Chromium 自带的 `navigator.mediaDevices.getDisplayMedia()`，弹出系统屏幕选择器，可选整个屏幕、某个窗口或标签页；按 Esc 取消。
- 取到画面后抓取一帧，画到 canvas 转成 PNG（最长边超过 3840 会等比缩到 3840，避免超大截图），生成 `截图-YYYYMMDD-HHmmss.png` 并加入附件草稿栏，可预览、移除，随后和普通图片附件一样随消息上传发送。
- 不自动发送；若当前 WebView2 运行时禁用/不支持屏幕捕获，会在提示行显示失败原因（不会静默）。
- 仅改了页面 `float.html`，**无需重启 DSH**；关掉浮窗再点「浮窗」重新打开即可生效。

## 修复六：浮窗的「新对话」改为新建独立会话

DSH 内核禁止 side 对话再分叉 side 对话（`a side conversation cannot be the source of another side conversation`）。当浮窗是从一条侧边对话打开的时，旧逻辑的 `fork({ origin: 'side' })` 会报这个错。

现在 `sidechat.start` 不再 fork，而是调用 `sessionController.create(...)`：

- 先用 `sessionQuery.observeSession(id)` 读当前会话头（拿 `cwd`、`parentSession`），并用 `workspaceRegistry.list()` 找到归属工作区（会话本身不在工作区时沿 `parentSession` 向上找），把新会话创建在同一工作区；找不到工作区就退回用当前会话的 `cwd`，再不行用默认 cwd。
- 每个浮窗新对话都是一条**普通、独立的会话**（不再是 `origin: 'side'`），所以从 side 会话里打开浮窗也不会再报嵌套错误；它不继承当前会话上下文，空态与输入框提示已改为「输入问题，开始新对话…」。
- 之前通过旧逻辑创建的 side 子线程仍可从浮窗的历史菜单打开并继续使用。
- 改了 `host.js`，需要重启一次 DSH 桌面端。

## 修复五：回答区排版（Markdown + 公式）＋ 流式输出去重

问题：浮窗原先的 `renderRich` 只认代码块/行内代码，标题、表格、加粗、`$…$` 公式全部按原文显示，生成结果看起来杂乱；另外宿主缓冲的是 live delta 列表，页面 700ms 轮询会反复拿到同一批增量并重复追加。

改动：

- `float.html` 的 `renderRich` 重写为轻量 Markdown 渲染器（纯 DOM 构建，不用 innerHTML）：标题、加粗/斜体/删除线、有序/无序/嵌套列表、任务列表、GFM 表格、引用、分隔线、链接、图片、带语言标签的代码块、行内代码。
- 新增轻量 LaTeX 渲染：行内 `$…$` / `\(…\)`、块级 `$$…$$` / `\[…\]`；支持希腊字母、常用运算符与关系符、上下标、`\frac`、`\sqrt`、`\text`、`\mathbf`、`\hat`/`\bar`/`\vec` 等；不认识的命令去掉反斜杠显示名字，`\begin{…}` 等复杂环境退化为等宽原文。不依赖任何外部库或网络。
- 流式输出（`applyLive`）也走 Markdown 渲染（90ms 节流重绘）。
- `host.js` 的 live 缓冲改为按 `(turn, step, chunk.index, kind)` 累积**完整文本快照**；页面用快照覆盖而非追加，重复轮询幂等。
- `render-test.mjs`：Markdown/公式渲染离线测试（DOM stub）；`test-bridge.mjs` 已同步到当前桥接（`sc.create` 新会话 + live 快照）。
- 说明：`sidechat.start` 在 2026-12-24 23:06 已被后续改为 `sc.create({ workspaceId })` 独立会话（不再从主对话 fork），本次改动没有回退它。新会话是 `origin` 为空的普通会话，会出现在主对话所在工作区的会话列表里。

生效：页面改动需要关闭浮窗再点「浮窗」重开；`host.js` 的 live 改动需要**完全退出并重新打开 DSH Desktop**。

## 生效

`host.js` 是宿主插件，需要**完全退出并重新打开 DSH Desktop**；`exe.config` 和页面 `float.html` 无需重启 DSH 即生效（但本次 host.js 有改动，仍需重启一次）。
