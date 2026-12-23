# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**TodoBa** — 印象笔记风格的本地 Markdown 待办管理桌面应用。Electron + React 18 + TypeScript + Vite，数据以 Markdown 文件形式存储在用户本地 vault 目录，支持艾森豪威尔四象限看板、版本历史、多主题切换、单次定时提醒与托盘常驻。

应用名 `TodoBa`，应用 ID `com.todoba.app`，默认 vault 路径 `~/Documents/TodoBa/`，默认主题 `evernote`。

## Commands

```bash
npm run dev          # 开发模式：electron-vite dev（主进程 + Vite dev server + Electron 一起启动）
npm run build        # 生产构建：编译 main/preload/renderer 到 out/
npm run preview      # 预览构建产物
npm run package      # 构建 + electron-builder 打平台安装包
npm run package:win  # 构建 + Windows NSIS x64 安装包
npm run typecheck    # tsc --noEmit 类型检查（唯一的代码质量工具，无 lint/测试）
```

**发版**：改 `package.json` + `package-lock.json` 的 `version` 并提交 → `git tag v0.7.4 && git push origin v0.7.4` → `.github/workflows/release.yml` 在 windows-latest 上构建，用 `GITHUB_TOKEN` 发布 Release（先 draft，`gh release edit --draft=false --latest` 转正）。工作流会校验 tag 与 package.json 版本一致，不一致直接失败。也可 `workflow_dispatch` 手填版本号。

CI 踩坑备忘：
- runner 在境外，仓库 `.npmrc` 的 npmmirror 源会超时/403，工作流里已把 lockfile 的 `resolved` 换成 `registry.npmjs.org` 并加 `--registry`
- npm 10（CI）比 npm 11（本地）严格：锁文件内部缺条目时 `npm ci` 直接 EUSAGE。锁文件请用 `npx npm@10 install --package-lock-only` 生成，再用 `npx npm@10 ci --dry-run` 验证；工作流另有 `npm install` 兜底
- npm 输出要经 `cmd /c` 执行，否则 PowerShell 会把 stderr 当错误
- 构建失败排查：`npm ci` / `tsc` 的报错会写成 check-run annotation，用 `GET /repos/{owner}/{repo}/check-runs/{id}/annotations` 可匿名读取（job logs 接口需要 admin 权限）

打包产物输出到 `release/`：
- `release/TodoBa-Setup-{version}.exe` — NSIS 安装程序
- `release/win-unpacked/TodoBa.exe` — 便携版（免安装直接运行）

构建前如果 `release/win-unpacked/TodoBa.exe` 正在运行需先关掉，否则无法覆盖（`taskkill //F //IM TodoBa.exe`）。

国内镜像配置在 `.npmrc`：npmmirror registry + electron/electron-builder 镜像。

## Build System

**electron-vite** 三个独立配置（见 `electron.vite.config.ts`）：

| Target | Entry | Output | 备注 |
|---|---|---|---|
| main | `electron/main/index.ts` | `out/main/` | `externalizeDepsPlugin()` 不打包 node_modules |
| preload | `electron/preload/index.ts` | `out/preload/` | 同上 |
| renderer | `src/index.html`（root 为 `src/`）| `out/renderer/` | `@vitejs/plugin-react` |

**Path aliases**（tsconfig + vite 两边都要配）：
- `@/*` → `src/*`
- `@main/*` → `electron/main/*`

electron-builder 配置嵌在 `package.json` 的 `"build"` 字段。`signAndEditExecutable: true`（默认值，**0.7.5 起改为 true**；此前是 false，导致 electron-builder 跳过整个 exe 资源编辑——版本信息、`--set-icon` 图标全都不写，0.7.4 及更早的安装版图标一直是 Electron 默认图标）。代码签名无证书时自动跳过（日志里 `no signing info identified, signing is skipped`），无需手动关闭。NSIS 为「辅助安装」模式（`oneClick: false` + `allowToChangeInstallationDirectory`），安装时可选择目录、创建桌面/开始菜单快捷方式。

## Architecture（三进程 Electron 架构）

### Main 进程 (`electron/main/`)

- `index.ts` — 应用入口：创建无边框 BrowserWindow（`frame: false`, `titleBarStyle: 'hidden'`，锁定态 400×560 登录窗、解锁后 1280×820，min 960×640），注册所有 IPC handler，启动 chokidar 监听 vault；单实例锁、`--hidden` 启动（自启用）、`app.setAppUserModelId('com.todoba.app')`、关闭到托盘、初始化提醒调度与托盘
- `ipc/todos.ts` — **核心**：Markdown 文件 CRUD、frontmatter 解析/序列化、原子写入、版本快照、回滚（写盘逻辑集中在 `services/todo-files.ts`）
- `ipc/settings.ts` — electron-store 包装，key：`theme`、`vaultPath`、`reminderEnabled`、`reminderSound`、`reminderDefaultTime`、`closeToTray`、`reminderPausedUntil`、`autoLockMinutes`，store 文件名 `todoba-settings.json`；提供 `onVaultChange` / `onReminderChange` 回调
- `ipc/reminders.ts` — 提醒列表/稍后/完成/清除、开机自启读写
- `ipc/auth.ts` — 本地账号：`auth:status / setup / login / reset`；`login` 失败时延迟 400ms 防爆破
- `services/auth.ts` — 本地账号服务：密码用 scrypt 加盐哈希存 `todoba-auth.json`（`%APPDATA%/TodoBa/`），文件里没有明文；`setupAccount` 校验用户名 ≤32 字符、密码 4~128 位，`login` 用 `timingSafeEqual` 比对，`resetAccount` 清空账号回到初始设置
- `services/markdown-parser.ts` — gray-matter 解析；所有字段都有 clamp/coerce 兜底（非法 quadrant→q2，非法 status→todo，非法 progress→0；缺 created/updated 用文件 mtime；`remind` 兼容 js-yaml 解析出的 Date）
- `services/markdown-writer.ts` — **原子写入**：先写 `{id}.md.tmp` 再 `fs.rename`，防崩溃损坏
- `services/file-watcher.ts` — chokidar 封装，含 `justWrote` Set 自写防抖（800ms TTL）；chokidar v4 不支持 glob，改为监听 vault 目录本身（`depth: 0`），在 handler 里过滤 `.md`（`.history/` 等子目录因此不会被监听）
- `services/history.ts` — 版本管理：每次更新前把旧内容快照到 `.history/{id}/{timestamp}.md`，每 todo 保留 50 版本
- `services/id.ts` — nanoid(8) 生成短 ID
- `services/todo-files.ts` — 统一的 list/read/create/update/delete/batchUpdate；写盘后 `markWrote` + `emitTodoChanged`，托盘操作可 `broadcast` 到渲染端
- `services/todo-events.ts` — 进程内事件总线（`changed` / `deleted` / `reload`），提醒调度器和托盘监听它，避免轮询
- `services/reminders.ts` — 提醒调度：30s tick + 到点精确 timer（`scheduleNext`）、内存缓存、`todoba-reminders.json` 运行态（`remindAt` / `lastNotifiedAt` / `snoozedUntil`）、系统通知、暂停、启动 15 分钟 / 恢复 12 小时宽限
- `services/tray.ts` — 托盘即设置中心：提醒分组、提醒设置（启用/提示音/默认时间/暂停）、安全（无操作自动锁定/立即锁定）、数据目录（打开/切换）、云同步（状态/设置/立即上传下载）、关闭到托盘、开机自启、退出；双击图标仅在存在已提醒过（due/snoozed）的事项时打开提醒中心，否则只打开主窗口
- `services/lock-manager.ts` — 会话锁：渲染端通过 `window:setLockedMode` 同步解锁状态，节流上报键鼠活动（`activity:ping`）；超过 `autoLockMinutes` 无操作时向渲染端发 `app:lock` 回到登录页，托盘「锁定 TodoBa」走同一通道
- `services/auto-launch.ts` — `app.setLoginItemSettings` 包装，仅打包版可用
- `services/window-manager.ts` — 主窗口引用、显示/隐藏、退出标记、向渲染端发送消息（含窗口重建时等待加载）

### Preload (`electron/preload/index.ts`)

`contextBridge.exposeInMainWorld('api', api)`，`contextIsolation: true`, `nodeIntegration: false`, `sandbox: false`。渲染端类型在 `src/types/ipc.d.ts`。

`window.api` 命名空间：
- `todos`：`list / read / create / update / delete / batchUpdate / versions / readVersion / rollback / onChange`
- `settings`：`get / set`
- `vault`：`pick / scan / onSwitched`（托盘切换数据目录后通知渲染端重载）
- `auth`：`status / setup / login / reset`
- `reminders`：`list / snooze / complete / clear / onFired / onOpen / onOpenCenter`
- `app`：`getAutoLaunch / setAutoLaunch / onLockRequest`
- `activity`：`ping`（节流上报键鼠活动，用于无操作自动锁定）
- `window`：`minimize / maximize / close / isMaximized / setLockedMode`（自定义标题栏用；`setLockedMode` 切换登录窗/主窗口尺寸，渲染端在 `unlocked` 变化时调用）

### Renderer (`src/`)

- `App.tsx` — 启动流程：`useAuthStore.init()` 先决定登录/设置/解锁 → 解锁后才 `useSettingsStore.init()` → `useTodoStore.loadAll()` → 订阅 `vault:changed` 增量更新；未解锁（`phase !== 'ready'`）时渲染 `LoginScreen`，提醒弹窗/托盘打开/快捷键全部跳过
- `components/auth/` — LoginScreen：无标题栏，整窗只保留居中登录卡片（400×560 登录窗内），右上角「退出」按钮直接结束进程（`app:quit`），登录卡显示用户名与上次登录时间，底部「忘记密码？重置账号」清空本地凭据回设置态（`window.confirm` 确认）；登录页/标题栏 logo 用 `src/assets/icon.png`（绿勾图标）；自动锁定后显示锁定原因
- `components/layout/` — AppLayout 三栏外壳、Sidebar（标签/主题/更新；提醒、安全、数据目录、云同步已移到托盘右键菜单）、TitleBar、SearchBar、TagList
- `components/kanban/` — KanbanBoard（DndContext）、QuadrantColumn（useDroppable）、TodoCard（useDraggable）
- `components/editor/` — TodoEditor、MetadataForm、MarkdownEditor（双栏 编辑/分栏/预览 + 500ms 防抖自动保存）、HistoryModal
- `components/list/` — TodoListView（扁平表格）
- `components/settings/` — ThemeSelector、UpdateSetting、SyncModal（WebDAV 云同步弹窗，由托盘菜单打开）
- `components/ui/` — Button/Input/Select/Badge/Modal/DatePicker（`mode="datetime"` 支持提醒时间）

## IPC 约定

- Channel 命名：`domain:action`（如 `todos:update`、`settings:get`）
- 单向推送：`vault:changed`（main → renderer），payload `{type: 'add'|'change'|'unlink', id: string}`
- 提醒推送：`reminder:fired`（批量到点提醒）、`reminder:open`（从通知/托盘打开某条）
- 所有 R→M 调用用 `ipcRenderer.invoke` + `ipcMain.handle`

## State Management（Zustand 三个 store）

- **useTodoStore** — `todos: Record<id, Todo>`、`selectedId`；`update`/`remove`/`create` 均为乐观更新（先改 Zustand 再发 IPC，IPC 返回后以服务端为准覆盖，主要用于拿到正确的 updated 时间戳）
- **useSettingsStore** — `theme`/`reminderDefaultTime`；`init()` 在启动和窗口重新获得焦点时重读（托盘里改的设置也能同步到侧栏）；`setTheme` 立即写 `document.documentElement.dataset.theme` 再持久化
- **useUiStore** — `view`（kanban/list）、`searchQuery`、`activeTag`、`showArchived`、`sidebarOpen`、`editorOpen`，纯同步

**Todo 类型**（`src/types/todo.ts` 和 `electron/main/types/todo.ts` 两边重复，小项目不抽 shared 包）：

```ts
type Quadrant = 'q1'|'q2'|'q3'|'q4';
type Status = 'todo'|'in-progress'|'done'|'cancelled'|'archived';
type Priority = 'low'|'medium'|'high'|'critical';
interface Todo {
  id: string; title: string; quadrant: Quadrant; status: Status; priority: Priority;
  progress: number; // 0-100
  due?: string; remind?: string; // due: YYYY-MM-DD; remind: 本地 yyyy-MM-ddTHH:mm
  created: string; updated: string; // ISO datetime / YYYY-MM-DD
  tags: string[]; body: string; // markdown
}
```

## Markdown 文件格式

每个 todo 一个 `{vaultPath}/{id}.md`：

```markdown
---
id: a1b2c3d4
title: 事项标题
quadrant: q1
status: in-progress
priority: high
progress: 40
due: 2026-07-28
remind: 2026-07-28T09:00
created: 2026-07-25T09:14:00+08:00
updated: 2026-07-25T14:02:00+08:00
tags: [work, reporting]
---

Markdown 正文……
```

- 标题**只存 frontmatter**，正文不写 H1，单一数据源
- `remind` 为本地墙钟时间、**不带时区**（单次提醒）；运行时通知状态不进 Markdown，存 `todoba-reminders.json`
- 版本历史在 `{vaultPath}/.history/{id}/`，文件名 `{ISO-timestamp-with-dashes}.md`
- `.history/` 在 `.gitignore`，且 chokidar 只监听 vault 顶层（`depth: 0`），不会触发 vault 事件

## Theming（CSS 变量）

- 所有颜色/半径/阴影用 CSS 自定义属性定义在 `src/themes/themes.css`
- 四套主题：`light` / `dark` / `eyecare` / `evernote`（默认），通过 `[data-theme="xxx"]` 选择器重写
- 组件**禁止硬编码颜色**，只引用 `var(--xxx)`
- 象限各自有 `--q1..--q4` 变量，主题独立配置
- 切换：`document.documentElement.dataset.theme = theme`

## Key Conventions（跨文件、非显而易见的约定）

1. **原子写入**（`markdown-writer.ts`）：所有写盘走 tmp + rename，崩溃不会有半写文件
2. **自写事件防抖**（`file-watcher.ts`）：每次 IPC 写盘后 `markWrote(id)` → 800ms 内忽略 chokidar 事件，避免反馈循环
3. **乐观 UI**（`useTodoStore.update`）：先改 Zustand 再 IPC；IPC 返回后用服务端值覆盖；外部编辑器修改通过 `vault:changed` → `reloadOne` 对账
4. **防抖自动保存**（`TodoEditor` + `useDebounce`）：编辑器本地 `draft` 状态，500ms 无输入触发 IPC 保存；`lastSavedRef` 对比字段避免无意义写入
5. **draft 与 store 同步边界**（`TodoEditor.tsx`）：draft 仅在 `selectedId`/`todo.id`/`todo.updated` 变化时从 store 重置——这保证回滚等外部更新能覆盖本地 draft（曾因只监听 id 导致回滚被自动保存覆盖的 bug）
6. **frontmatter 容错解析**：单字段损坏不会让整个文件失败，clamp 到默认值继续加载
7. **DOMPurify**：所有 Markdown preview HTML 消毒防 XSS
8. **删除撤销**：乐观删除 + 5 秒 toast 内含撤销按钮，撤销走 `todos:create` 保留原 id 重建
9. **拖放**：@dnd-kit/core，PointerSensor 5px 激活距离（避免点击被识别为拖放），closestCorners 碰撞检测，DragOverlay 显示带阴影的卡片克隆
10. **frameless 窗口**：TitleBar 自己画 `-webkit-app-region: drag`，按钮区域 `no-drag`，最小化/最大化/关闭走 `window:*` IPC
11. **提醒调度**（`services/reminders.ts`）：30s tick 兜底 + `scheduleNext` 到点精确定时器（误差 ~1s，0.7.1 起）；`lastNotifiedAt` 防重复通知，`snoozedUntil` 优先于 `remind`；启动宽限 15 分钟、休眠恢复宽限 12 小时，超出的只留在托盘列表不弹通知
12. **提醒运行态与 Markdown 分离**：`remind` 进 frontmatter，`lastNotifiedAt`/`snoozedUntil` 进 `todoba-reminders.json`；换 vault 会清空运行态
13. **托盘即提醒中心**：`tray.ts` 右键动态菜单按「待处理/稍后提醒/今天」分组，操作直接改 Markdown（`completeReminder`/`clearReminder` 会 `broadcast` 让渲染端刷新）；单击托盘图标打开窗口，双击仅在存在已提醒过（due/snoozed）的事项时打开应用内提醒中心（`reminder:open-center` → `ReminderCenter`），否则只打开主窗口；图标 `resources/tray.png`（有到期换 `tray-alert.png`），打包时随 `files` 进 asar。**应用图标**：`resources/icon.png`（256×256 绿勾，与托盘一致）+ `resources/icon.ico`（多尺寸），`package.json` `build.win.icon` 指向 ico；渲染端 logo 用 `src/assets/icon.png`（是 resources/icon.png 的副本）
14. **通知双通道**：窗口失焦时发系统通知（点击打开对应事项）；窗口聚焦时由渲染端弹 in-app toast，避免重复打扰
15. **自启与单实例**：`app.requestSingleInstanceLock()` 防止自启 + 手动启动出现两个托盘；自启用 `setLoginItemSettings({ args: ['--hidden'] })`，仅打包版可用；`--hidden` 启动时不显示窗口，只留托盘
16. **会话锁定**：`useAuthStore.lock()` 把 phase 切回 `login`（未设账号则 `setup`），不重启进程；主进程 `lock-manager` 维护解锁状态与最后活动时间，`autoLockMinutes`（默认 30，0=从不）内无键鼠操作就发 `app:lock`，渲染端按 15s 节流上报 `activity:ping`；托盘右键「锁定 TodoBa」立即锁定；锁定期间收到的提醒打开请求会暂存，登录后补开
17. **登录页不受提醒干扰**：`phase !== 'ready'` 时跳过应用内提醒 toast / 提醒中心 / 编辑器，避免盖在登录卡片上；系统通知仍照常发送

## 没有的东西

- 没有 ESLint / Prettier 配置
- 没有测试框架（无 vitest/jest/playwright）
- 没有 CI 配置
- 没有代码签名（打包时跳过 signtool，安装会有"未知发布者"提示，预期行为）
