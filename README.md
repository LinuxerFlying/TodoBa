# TodoBa

> v0.7.7 · 印象笔记风格的本地 Markdown 待办管理桌面应用 — 四象限看板 · 版本历史 · 定时提醒 · WebDAV 云同步 · 会话锁定

![technology](https://img.shields.io/badge/Electron-33-47848F) ![react](https://img.shields.io/badge/React-18-61DAFB) ![typescript](https://img.shields.io/badge/TypeScript-5-3178C6) ![release](https://img.shields.io/github/v/release/LinuxerFlying/TodoBa?color=2DBE60&label=release)

## 📸 界面预览

| 四象限看板 | 列表视图 |
| --- | --- |
| ![四象限看板](docs/screenshots/kanban.png) | ![列表视图](docs/screenshots/list.png) |

| 事项编辑（富文本 / Markdown） | 深色主题 |
| --- | --- |
| ![事项编辑](docs/screenshots/editor.png) | ![深色主题](docs/screenshots/dark.png) |

<p align="center">
  <img src="docs/screenshots/login.png" alt="登录页" width="320" />
</p>

## ✨ 功能特性

- **📝 Markdown 一事项一文件**：数据完全保存在本地 Markdown 文件中，便于版本控制、外部编辑、数据迁移
- **🎯 四象限看板**（艾森豪威尔矩阵）：紧急重要 / 重要不紧急 / 紧急不重要 / 不重要不紧急，拖放即可分类
- **🕘 版本历史与回滚**：每次修改前自动快照旧内容，每个事项保留 50 个历史版本，随时回滚
- **📊 进度管理**：每个事项支持 0–100% 进度，看板卡片与列表均可直接拖动进度条或用左右箭头调节（仅「进行中」状态可修改）
- **🔔 定时提醒**：每个事项可设置一个提醒时间，到点弹出 Windows 通知；支持稍后提醒 / 完成 / 清除 / 暂停
- **🖥️ 托盘常驻**：关闭窗口后继续在托盘运行，提醒不中断；托盘右键即「设置中心」——提醒设置、安全（自动锁定）、数据目录、云同步、开机自启全在托盘菜单里
- **☁️ WebDAV 云同步**：支持坚果云 / 自定义 WebDAV 服务器，可选 AES-256 加密，冲突自动备份
- **🔐 本地账号与会话锁定**：密码 scrypt 加盐哈希存储，支持无操作自动锁定（5/15/30/60/120 分钟或从不）与托盘一键锁定
- **🏷️ 状态管理**：待办 / 进行中 / 已完成 / 已取消 / 已归档
- **📅 备注与标签**：Markdown 富文本备注（编辑/分栏/预览）、标签聚合过滤、截止日期、优先级
- **🔍 全文搜索**：标题、正文、标签一次搜到
- **🎨 四套主题**：明亮 / 深色 / 护眼绿 / 印象黄，一键切换并持久化
- **⌨️ 键盘快捷键**：Ctrl+N 新建 / Ctrl+F 搜索 / Ctrl+1–4 设象限 / Ctrl+D 删除 / Esc 取消
- **↩️ 删除撤销**：5 秒内可撤销删除
- **📁 外部同步**：vault 目录通过 chokidar 监听，外部编辑器修改实时同步
- **💾 原子写入**：写临时文件 + rename，断电不损坏数据

## 📦 Markdown 文件格式

每个待办事项一个独立 `.md` 文件，YAML frontmatter 存元数据，正文为 Markdown 备注：

```markdown
---
id: a1b2c3d4
title: 完成季度报告
quadrant: q1          # q1-q4
status: in-progress   # todo / in-progress / done / cancelled / archived
priority: high        # low / medium / high / critical
progress: 40          # 0-100
due: 2026-07-28
remind: 2026-07-28T09:00  # 本地时间，无时区；单次提醒
created: 2026-07-25T09:14:00+08:00
updated: 2026-07-25T14:02:00+08:00
tags: [work, reporting]
---

## 备注

- [x] 起草大纲
- [ ] 收集数据
```

- 标题只存 frontmatter，正文不写 H1，单一数据源
- 版本历史在 `{vault}/.history/{id}/`，通知运行状态在 `%APPDATA%/TodoBa/todoba-reminders.json`，都不污染 Markdown

## 🚀 开发

```bash
npm install        # 安装依赖
npm run dev        # 开发模式（主进程 + Vite dev server）
npm run build      # 构建
npm run package    # 打包为可安装程序 (Windows NSIS)
npm run typecheck  # 类型检查
```

### 发版（GitHub Actions 自动）

```bash
# 1. 改版本号（package.json + package-lock.json），提交
# 2. 打 tag 并推送，剩下的交给 Actions
git tag v0.7.7
git push origin v0.7.7
```

工作流 `.github/workflows/release.yml` 会在 Windows runner 上构建并发布 Release（exe + blockmap + latest.yml），已安装的客户端启动后会检测到新版本。也可在 Actions 页面手动 `Run workflow` 并填写版本号。

## 🗂️ 项目结构

```
electron/           主进程 + preload（三进程架构）
  main/
    index.ts        应用入口：窗口 / IPC / 单实例 / 托盘 / 提醒调度
    ipc/            todos / settings / reminders / auth / sync / updater / assets
    services/       markdown-parser / writer / file-watcher / history / todo-files /
                    reminders / tray / sync-engine / webdav-client / lock-manager / auth
  preload/index.ts  contextBridge 暴露 window.api
src/                渲染进程 (React)
  components/
    layout/         AppLayout / Sidebar / TitleBar / SearchBar / TagList
    kanban/         KanbanBoard / QuadrantColumn / TodoCard
    editor/         TodoEditor / MetadataForm / MarkdownEditor / HistoryModal
    list/           TodoListView
    auth/           LoginScreen（登录 / 设置账号 / 解锁）
    reminders/      ReminderCenter（应用内提醒中心）
    settings/       ThemeSelector / UpdateSetting / SyncModal / EncryptionPanel
    ui/             Button / Input / Select / Badge / Modal / DatePicker
  store/            Zustand: useTodo / useSettings / useUi / useAuth / useSync / useUpdater
  hooks/            useDebounce / useHotkeys
  themes/           四套主题 CSS 变量
  lib/              date / markdown / classnames / open-todo 工具
  styles/           global / sidebar / kanban / editor / reminders / sync / auth
```

## ⌨️ 快捷键

| 快捷键 | 功能 |
|---|---|
| `Ctrl/Cmd + N` | 新建事项 |
| `Ctrl/Cmd + F` | 聚焦搜索 |
| `Ctrl/Cmd + 1~4` | 设置象限 q1~q4 |
| `Ctrl/Cmd + D` | 删除选中事项 |
| `Esc` | 清除搜索 / 取消选中 |

## 🔔 提醒与托盘

- 提醒时间写入 Markdown 的 `remind` 字段（`yyyy-MM-ddTHH:mm`，本地时间），随文件一起同步
- 运行状态（已通知 / 稍后提醒）存在 `%APPDATA%/TodoBa/todoba-reminders.json`，不污染 Markdown
- 主进程 30 秒轮询兜底，并按最近一条提醒的时间设定精确定时器（实际误差约 1 秒）；启动时 15 分钟内、休眠恢复 12 小时内的过期提醒会补发，更早的只保留在托盘列表
- **托盘即设置中心**：右键托盘菜单按「提醒中心 / 稍后提醒 / 今天」分组展示提醒，单条可打开、稍后提醒、标记完成、清除；「提醒设置」里可开关提醒、提示音、默认提醒时间、暂停提醒
- 双击托盘图标：仅在存在已到点 / 稍后提醒（待处理）事项时打开应用内提醒中心，否则与单击一样只打开主窗口
- 关闭窗口默认最小化到托盘（托盘「关闭时最小化到托盘」勾选切换）；开机自启使用系统登录项，仅安装版可用
- Windows 通知依赖安装版快捷方式的应用 ID（`com.todoba.app`），开发/便携模式可能不显示系统通知

## 🔐 安全与会话锁定

- 首次使用需设置本地账号（用户名 + 密码），密码用 scrypt 加盐哈希存入 `%APPDATA%/TodoBa/todoba-auth.json`，不存明文
- 托盘「安全 → 无操作自动锁定」可设为 从不 / 5 / 15 / 30 / 60 / 120 分钟；「锁定 TodoBa」立即回到登录页
- 锁定期间收到的提醒打开 / 提醒中心 / 云同步设置请求会暂存，登录后自动补开

## ☁️ WebDAV 云同步

- 支持坚果云（预设地址）或自定义 WebDAV 服务器，可设置同步目录与自动同步间隔
- 可选 AES-256 加密（密码不随配置上传），同步文件与本地 `.md` 保持一致
- 手动上传 / 下载可从托盘「云同步」菜单触发，冲突文件自动备份并统计

## 🎨 主题

通过 `data-theme` 属性 + CSS 变量实现，组件无硬编码颜色：

- `light` — 明亮
- `dark` — 深色
- `eyecare` — 护眼豆沙绿
- `evernote` — 印象笔记经典米黄（默认）

## 📄 License

MIT
