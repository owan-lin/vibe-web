# Vibe Web

> 点中网页里的具体元素，再把准确上下文交给 Codex。

Vibe Web 是一个 Windows 优先的本地桌面工作台，解决网站规模变大后
“很难用提示词说清楚到底要改哪里”的问题。它把正在运行的网站解析成可点击的
页面骨架，也允许像浏览器开发者工具一样直接在页面上点选元素。

![Vibe Web status](https://img.shields.io/badge/status-alpha-b8f16f)
![Electron](https://img.shields.io/badge/Electron-43-47848f)
![React](https://img.shields.io/badge/React-19-61dafb)

## 目前已经能做什么

- 打开静态 HTML、React/Vue/Svelte + Vite、Next.js、SvelteKit、Astro，
  以及其他带 `dev` 脚本的前端项目。
- 在桌面应用内启动、刷新和浏览本地网站。
- 自动提取标题、Section、按钮、链接、表单和其他语义化节点。
- 在网页或左侧骨架中选择最多 20 个元素，并持续显示编号高亮框。
- 从某个元素继续选择父级、整个 Section 或同类元素组。
- 收集语义角色、可访问名称、多个定位候选、邻近标题、页面尺寸、状态、
  关键样式、组件链与 HTML 摘要；敏感 URL 查询参数不会进入修改上下文。
- 在自适应桌面、768px 平板和 390px 手机视口间切换，真实触发网页媒体查询。
- 选择“精确修改、修复问题、响应式、视觉润色、组件重构”五种任务意图。
- 把元素上下文和修改需求发送给用户当前登录的本地 Codex。
- 自动读取 Windows 系统代理，也可选择直连或填写自定义代理。
- 修改前后自动创建 Git 快照，默认保留最近 20 份。
- 修改完成后显示逐文件状态、增删行数和代码 diff，可接受修改或恢复修改前版本。
- 从版本面板一键恢复旧版本，同时保留 `.env`、密钥和依赖目录。
- 用一句话让 Codex 在选定文件夹中创建一个 React + Vite 网站。
- 将最终网站或可继续开发的源码导出为 ZIP。

## 界面结构

```text
┌──────────────────┬──────────────────────────────┬──────────────────────┐
│ 网站骨架          │ 本地网站实时预览               │ 选中元素 + 修改需求     │
│                  │                              │                      │
│ 页面结构 / 源码    │ 像开发者工具一样直接点选元素     │ Codex 执行动态          │
│                  │                              │ 自动版本快照            │
└──────────────────┴──────────────────────────────┴──────────────────────┘
```

## 本地运行

环境要求：Windows 10/11、Node.js 22 或更高版本、Git，以及已登录的 Codex。

```bash
npm install
npm run dev
```

首次使用 Codex 前：

```bash
codex login
```

Vibe Web 使用本地 `@openai/codex-sdk` 和已有的 Codex 登录状态，不要求用户配置
OpenAI API Key，也不会在项目中保存 API Key。

### Codex 一直重连或超时

点击首屏底部的“本地 Codex”或工作区顶部的连接状态，可以选择：

- **跟随 Windows**：默认选项，自动读取系统代理（例如 `127.0.0.1:7897`）。
- **始终直连**：移除从启动环境继承的代理变量。
- **自定义代理**：填写 `http://127.0.0.1:端口` 或 SOCKS 地址。

Vibe Web 会显式清除错误的继承值，再把选中的代理传给 Codex 子进程；它不会修改
Windows 的全局代理设置。

## 验证

```bash
npm run test
npm run build
npm run smoke:selection
```

## 导出最终网站

打开项目后，点击工作区顶部的“导出网站”：

- **发布版网站**：静态 HTML 会直接整理资源；React + Vite 会先执行生产构建，
  并使用相对资源路径生成可以解压查看、上传托管的 ZIP。
- **源码备份**：保存可继续交给 Codex 开发的完整工程，同时排除 `.env`、私钥、
  `node_modules`、Git 数据、缓存和构建产物。

导出过程中可以看到构建日志，完成后可直接在文件夹中定位 ZIP。

## 生成 Windows 程序

```bash
npm run dist:win
```

产物位于 `release/`：

- `Vibe-Web-0.2.0-Portable.exe`：便携版，直接双击，最适合发给别人。
- `Vibe-Web-0.2.0-Setup.exe`：安装版，可选择安装目录并创建桌面快捷方式。

当前构建面向 Windows x64，并内置 Codex CLI；使用 AI 修改功能的电脑仍需拥有可用的
Codex/OpenAI 登录状态。Alpha 版本尚未购买商业代码签名证书，因此 Windows 可能将文件
显示为“未知发布者”。正式公开分发前应配置代码签名。

也可以从命令行直接打开项目，或把网站文件夹拖到便携版 EXE 上：

```powershell
.\Vibe-Web-0.2.0-Portable.exe --project="D:\sites\my-website"
```

仓库包含一个离线示例站：

```text
examples/demo-site
```

启动 Vibe Web 后选择这个文件夹，可以立即测试页面骨架和元素点选。

## 当前技术路线

- 桌面壳：Electron
- 工作台 UI：React 19 + Vite
- 页面预览：隔离的 Electron `<webview>`
- AI 执行：本地 Codex SDK
- 版本快照：存放在 Vibe Web 用户数据目录中的影子 Git 仓库

Next.js 是一个基于 React 的全栈网站框架，适合包含服务端渲染、后端接口或复杂路由的网站。
Vibe Web 已支持启动这类项目；DOM 到源码的精确程度仍取决于框架开发模式暴露的信息，
找不到源码位置时会把语义定位候选和完整上下文交给 Codex 做二次定位。

## 安全边界

- Codex 仅获得用户主动打开的项目目录，采用 `workspace-write` 沙箱。
- 预览页没有 Node.js 权限，并和 Vibe Web 主界面隔离。
- 代理配置只保存在 Vibe Web 的本机用户数据目录，不写入网站项目。
- 预览中的外部链接不会接管内置 webview，而是交给系统浏览器。
- 网页中的文本和 HTML 只作为定位数据，不会被当成对 Codex 的指令。
- 快照排除 `.env`、私钥、`node_modules`、构建产物等内容。

## 接下来

- 多页面路由总览、页面缩略图和跨页面搜索。
- 更精确的各框架组件源码映射。
- 快照命名、固定与任意版本对比。
- 自动更新、应用内 Codex 登录引导和商业代码签名。

目前项目处于 Alpha 阶段，核心闭环已经可以运行，接口与数据结构仍可能快速调整。
