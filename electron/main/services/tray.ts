import {
  app,
  dialog,
  Menu,
  Notification,
  shell,
  Tray,
  nativeImage,
  type MenuItemConstructorOptions
} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { applyVaultPath, getSettings, setSettings } from '../ipc/settings';
import {
  clearReminder,
  completeReminder,
  hasPendingReminders,
  listReminderViews,
  onRemindersUpdated,
  openReminder,
  snoozeReminder,
  tickNow,
  type ReminderView
} from './reminders';
import { getAutoLaunch, isAutoLaunchSupported, setAutoLaunch } from './auto-launch';
import { isSessionUnlocked, requestLock } from './lock-manager';
import { syncEngine } from './sync-engine';
import { setQuitting, showMainWindow, sendToRenderer } from './window-manager';

let tray: Tray | null = null;
let unsubscribe: (() => void) | null = null;

function iconPath(alert: boolean): string {
  const root = process.env.APP_ROOT || process.cwd();
  return path.join(root, 'resources', alert ? 'tray-alert.png' : 'tray.png');
}

function loadIcon(alert: boolean) {
  const file = iconPath(alert);
  let image = nativeImage.createFromPath(file);
  if (image.isEmpty()) {
    // Fallback for asar archives where createFromPath may not resolve.
    try {
      image = nativeImage.createFromBuffer(fs.readFileSync(file));
    } catch {
      /* handled below */
    }
  }
  if (image.isEmpty()) {
    console.warn('[tray] icon not found or empty:', file);
    return nativeImage.createEmpty();
  }
  return image;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function formatViewTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (sameDay) return `今天 ${time}`;
  return `${d.getMonth() + 1}月${d.getDate()}日 ${time}`;
}

function inMinutes(minutes: number): string {
  return new Date(Date.now() + minutes * 60_000).toISOString();
}

function atTomorrow(hour: number): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
}

function endOfToday(): string {
  const d = new Date();
  d.setHours(23, 59, 59, 999);
  return d.toISOString();
}

function notify(title: string, body: string) {
  if (!Notification.isSupported()) return;
  try {
    new Notification({ title, body, silent: true }).show();
  } catch {
    /* notifications are best-effort */
  }
}

const DEFAULT_TIME_PRESETS = ['07:00', '08:00', '09:00', '12:00', '18:00', '20:00'];

function defaultTimeSubmenu(current: string): MenuItemConstructorOptions {
  const value = current || '09:00';
  const times = Array.from(new Set([...DEFAULT_TIME_PRESETS, value])).sort();
  return {
    label: `默认提醒时间（${value}）`,
    submenu: times.map((time) => ({
      label: time,
      type: 'radio' as const,
      checked: time === value,
      click: () => {
        setSettings({ reminderDefaultTime: time });
        refreshTray();
      }
    }))
  };
}

function autoLockSubmenu(current: number): MenuItemConstructorOptions {
  const choices = [0, 5, 15, 30, 60, 120];
  const label = (m: number) => {
    if (m === 0) return '从不';
    if (m === 60) return '1 小时';
    if (m === 120) return '2 小时';
    return `${m} 分钟`;
  };
  return {
    label: '无操作自动锁定',
    submenu: choices.map((m) => ({
      label: label(m),
      type: 'radio' as const,
      checked: current === m,
      click: () => {
        setSettings({ autoLockMinutes: m });
        refreshTray();
      }
    }))
  };
}

function pauseSubmenu(paused: boolean, pausedUntil: string): MenuItemConstructorOptions {
  return {
    label: paused ? `提醒已暂停（至 ${formatViewTime(pausedUntil)}）` : '暂停提醒',
    submenu: [
      {
        label: '暂停 1 小时',
        click: () => {
          setSettings({ reminderPausedUntil: inMinutes(60) });
          refreshTray();
        }
      },
      {
        label: '暂停到今天结束',
        click: () => {
          setSettings({ reminderPausedUntil: endOfToday() });
          refreshTray();
        }
      },
      {
        label: '恢复提醒',
        enabled: paused,
        click: () => {
          setSettings({ reminderPausedUntil: '' });
          refreshTray();
          void tickNow();
        }
      }
    ]
  };
}

async function chooseVaultPathFromTray() {
  const current = getSettings().vaultPath;
  const result = await dialog.showOpenDialog({
    title: '选择 TodoBa 数据目录',
    defaultPath: current,
    properties: ['openDirectory', 'createDirectory']
  });
  if (result.canceled || result.filePaths.length === 0) return;
  const next = result.filePaths[0];
  if (!next || path.resolve(next) === path.resolve(current)) return;
  applyVaultPath(next);
  // 让已解锁的窗口立即重载新目录下的事项；锁定态等登录后统一加载。
  sendToRenderer('vault:switched', { vaultPath: next });
  notify('TodoBa 数据目录已切换', next);
}

async function runSyncFromTray(direction: 'push' | 'pull') {
  const result = await syncEngine.run(direction);
  const verb = direction === 'push' ? '上传' : '下载';
  if (!result.ok) {
    if (result.error) notify('TodoBa 云同步失败', result.error);
    return;
  }
  const parts = [`已${verb} ${result.transferred} 个文件`];
  if (result.deleted) parts.push(`删除 ${result.deleted} 个`);
  if (result.conflicts) parts.push(`冲突 ${result.conflicts} 个（已备份）`);
  notify(`TodoBa 云同步（${verb}）`, parts.join('，'));
}

function ellipsisPath(text: string, max = 54): string {
  if (text.length <= max) return text;
  return text.slice(0, 16) + '…' + text.slice(-(max - 17));
}

function vaultSubmenu(): MenuItemConstructorOptions {
  const vaultPath = getSettings().vaultPath;
  return {
    label: '数据目录',
    submenu: [
      { label: vaultPath ? ellipsisPath(vaultPath) : '未设置', enabled: false },
      { type: 'separator' },
      {
        label: '在资源管理器中打开',
        enabled: Boolean(vaultPath),
        click: () => {
          if (vaultPath) void shell.openPath(vaultPath);
        }
      },
      { label: '选择数据目录…', click: () => void chooseVaultPathFromTray() }
    ]
  };
}

function syncSubmenu(): MenuItemConstructorOptions {
  const state = syncEngine.getState();
  const status = state.running ? '同步进行中…' : state.configured ? '已配置' : '未配置';
  const last = state.lastSyncAt ? `上次同步：${formatViewTime(state.lastSyncAt)}` : '尚未同步';
  return {
    label: `云同步${state.configured ? '' : '（未配置）'}`,
    submenu: [
      { label: `状态：${status}`, enabled: false },
      { label: last, enabled: false },
      { type: 'separator' },
      {
        label: '云同步设置…',
        click: () => {
          showMainWindow();
          sendToRenderer('sync:open-modal', null);
        }
      },
      {
        label: '立即上传',
        enabled: state.configured && !state.running,
        click: () => void runSyncFromTray('push')
      },
      {
        label: '立即下载',
        enabled: state.configured && !state.running,
        click: () => void runSyncFromTray('pull')
      }
    ]
  };
}

function reminderSubmenu(view: ReminderView): MenuItemConstructorOptions {
  return {
    label: `「${view.title}」  ${formatViewTime(view.nextAt)}`,
    submenu: [
      { label: '打开', click: () => openReminder(view.id) },
      { type: 'separator' },
      { label: '稍后 10 分钟', click: () => void snoozeReminder(view.id, inMinutes(10)) },
      { label: '稍后 1 小时', click: () => void snoozeReminder(view.id, inMinutes(60)) },
      { label: '明天 09:00', click: () => void snoozeReminder(view.id, atTomorrow(9)) },
      { type: 'separator' },
      { label: '标记完成', click: () => void completeReminder(view.id) },
      { label: '清除提醒', click: () => void clearReminder(view.id) }
    ]
  };
}

function reminderGroup(label: string, views: ReminderView[]): MenuItemConstructorOptions {
  if (views.length === 0) {
    return { label: `${label}（0）`, enabled: false };
  }
  const shown = views.slice(0, 20);
  const submenu = shown.map(reminderSubmenu);
  if (views.length > shown.length) {
    submenu.push({
      type: 'separator'
    });
    submenu.push({
      label: `还有 ${views.length - shown.length} 条…`,
      click: () => showMainWindow()
    });
  }
  return { label: `${label}（${views.length}）`, submenu };
}

export function buildTrayMenu(): Menu {
  const settings = getSettings();
  const views = listReminderViews();
  const due = views.filter((v) => v.state === 'due');
  const snoozed = views.filter((v) => v.state === 'snoozed');
  const today = views.filter((v) => v.state === 'today');
  const paused = Boolean(
    settings.reminderPausedUntil && Date.parse(settings.reminderPausedUntil) > Date.now()
  );

  const template: MenuItemConstructorOptions[] = [
    { label: '打开 TodoBa', click: () => showMainWindow() },
    { type: 'separator' },
    reminderGroup('提醒中心', due),
    reminderGroup('稍后提醒', snoozed),
    reminderGroup('今天', today),
    { type: 'separator' },
    {
      label: '提醒设置',
      submenu: [
        {
          label: '启用提醒',
          type: 'checkbox',
          checked: settings.reminderEnabled,
          click: (item) => {
            setSettings({ reminderEnabled: item.checked });
            refreshTray();
            void tickNow();
          }
        },
        {
          label: '提示音',
          type: 'checkbox',
          checked: settings.reminderSound,
          click: (item) => {
            setSettings({ reminderSound: item.checked });
            refreshTray();
          }
        },
        { type: 'separator' },
        defaultTimeSubmenu(settings.reminderDefaultTime),
        { type: 'separator' },
        pauseSubmenu(paused, settings.reminderPausedUntil)
      ]
    },
    {
      label: '安全',
      submenu: [
        autoLockSubmenu(settings.autoLockMinutes),
        { type: 'separator' },
        {
          label: '锁定 TodoBa',
          enabled: isSessionUnlocked(),
          click: () => {
            requestLock('manual');
          }
        }
      ]
    },
    vaultSubmenu(),
    syncSubmenu(),
    { type: 'separator' },
    {
      label: '关闭时最小化到托盘',
      type: 'checkbox',
      checked: settings.closeToTray,
      click: (item) => {
        setSettings({ closeToTray: item.checked });
        refreshTray();
      }
    },
    {
      label: isAutoLaunchSupported() ? '开机自动启动' : '开机自动启动（仅安装版）',
      type: 'checkbox',
      checked: getAutoLaunch(),
      enabled: isAutoLaunchSupported(),
      click: (item) => {
        setAutoLaunch(item.checked);
        refreshTray();
      }
    },
    { type: 'separator' },
    {
      label: '退出 TodoBa',
      click: () => {
        setQuitting(true);
        app.quit();
      }
    }
  ];

  return Menu.buildFromTemplate(template);
}

export function refreshTray() {
  if (!tray) return;
  const views = listReminderViews();
  const dueCount = views.filter((v) => v.state === 'due').length;
  const settings = getSettings();
  const paused = Boolean(
    settings.reminderPausedUntil && Date.parse(settings.reminderPausedUntil) > Date.now()
  );

  const suffix = paused ? '（提醒已暂停）' : dueCount > 0 ? ` · ${dueCount} 条提醒待处理` : '';
  tray.setToolTip(`TodoBa${suffix}`);
  tray.setImage(loadIcon(dueCount > 0));
}

export function createTray() {
  if (tray) return;
  try {
    tray = new Tray(loadIcon(false));
  } catch (err) {
    console.error('[tray] failed to create tray icon', err);
    return;
  }

  // Single click brings the window up; double click opens the in-app reminder
  // center only when something has actually been reminded (due / snoozed).
  // Otherwise a double click just opens the main window like a single click.
  // Windows emits `click` before `double-click`, so the single-click action
  // waits briefly to see whether a second click follows.
  let clickTimer: NodeJS.Timeout | null = null;
  tray.on('click', () => {
    if (clickTimer) return;
    clickTimer = setTimeout(() => {
      clickTimer = null;
      showMainWindow();
    }, 260);
  });
  tray.on('double-click', () => {
    if (clickTimer) {
      clearTimeout(clickTimer);
      clickTimer = null;
    }
    showMainWindow();
    if (hasPendingReminders()) {
      sendToRenderer('reminder:open-center', null);
    }
  });
  tray.on('right-click', () => {
    if (!tray) return;
    tray.popUpContextMenu(buildTrayMenu());
  });

  unsubscribe = onRemindersUpdated(refreshTray);
  refreshTray();
}

export function destroyTray() {
  unsubscribe?.();
  unsubscribe = null;
  tray?.destroy();
  tray = null;
}

export function isTrayReady(): boolean {
  return tray !== null;
}
