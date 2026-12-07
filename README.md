# TodoBa

> v0.6.0 · 印象笔记风格的 Markdown 待办管理工具 — 四象限看板 · Markdown 存储 · 多主题

![technology](https://img.shields.io/badge/Electron-33-47848F) ![react](https://img.shields.io/badge/React-18-61DAFB) ![typescript](https://img.shields.io/badge/TypeScript-5-3178C6)

## ✨ 功能特性

- **📝 Markdown 一事项一文件**：数据完全保存在本地 Markdown 文件中，便于版本控制、外部编辑、数据迁移
- **🎯 四象限看板**（艾森豪威尔矩阵）：紧急重要 / 重要不紧急 / 紧急不重要 / 不重要不紧急，拖放即可分类
- **📊 进度管理**：每个事项支持 0–100% 进度滑块
- **🔔 定时提醒**：每个事项可设置一个提醒时间，到点弹出 Windows 通知；托盘图标右键即提醒中心（可稍后提醒 / 完成 / 清除 / 暂停）
- **🖥️ 托盘常驻**：关闭窗口后继续在托盘运行，提醒不中断；支持开机自动启动
- **🏷️ 状态管理**：待办 / 进行中 / 已完成 / 已取消 / 已归档
- **📅 备注与标签**：支持 Markdown 富文本备注（双栏预览）、标签聚合过滤、截止日期、优先级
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
# 1. 先改版本号（package.json + package-lock.json），提交
# 2. 打 tag 并推送，剩下的交给 Actions
git tag v0.7.4
git push origin v0.7.4
```

工作流 `.github/workflows/release.yml` 会在 Windows runner 上构建并发布 Release（exe + blockmap + latest.yml），已安装的客户端启动后会检测到新版本。也可在 Actions 页面手动 `Run workflow` 并填写版本号。

## 🗂️ 项目结构

```
electron/           主进程 + preload
  main/
    index.ts        应用入口
    ipc/            todos / settings / assets / sync / updater / reminders IPC
    services/       markdown-parser / writer / file-watcher / history / crypto / sync / reminders / tray
    types/
  preload/index.ts  contextBridge 暴露 window.api
src/                渲染进程 (React)
  components/
    layout/         AppLayout / Sidebar / TitleBar / SearchBar / TagList
    kanban/         KanbanBoard / QuadrantColumn / TodoCard
    editor/         TodoEditor / MetadataForm / MarkdownEditor / ProgressSlider
    list/           TodoListView
    settings/       ThemeSelector / VaultPathSetting / ReminderSetting
    ui/             Button / Input / Select / Badge / Modal / DatePicker
  store/            Zustand: useTodo / useSettings / useUi
  hooks/            useDebounce / useHotkeys
  themes/           四套主题 CSS 变量
  lib/              date / markdown / classnames 工具
  styles/           global / sidebar / kanban / editor / datepicker / reminders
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
- 托盘图标右键是提醒中心：按「待处理 / 稍后提醒 / 今天」分组，可对单条提醒稍后提醒、标记完成、清除或打开；单击图标打开窗口，双击图标直接打开应用内的提醒中心
- 关闭窗口默认最小化到托盘（可在托盘或侧边栏切换）；开机自启使用系统登录项，仅安装版可用
- Windows 通知依赖安装版快捷方式的应用 ID（`com.todoba.app`），开发/便携模式可能不显示系统通知

## 🎨 主题

通过 `data-theme` 属性 + CSS 变量实现，组件无硬编码颜色：

- `light` — 明亮
- `dark` — 深色
- `eyecare` — 护眼豆沙绿
- `evernote` — 印象笔记经典米黄（默认）

## 📄 License

MIT
