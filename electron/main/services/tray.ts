import { app, Menu, Tray, nativeImage, type MenuItemConstructorOptions } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { getSettings, setSettings } from '../ipc/settings';
import {
  clearReminder,
  completeReminder,
  listReminderViews,
  onRemindersUpdated,
  openReminder,
  snoozeReminder,
  tickNow,
  type ReminderView
} from './reminders';
import { getAutoLaunch, isAutoLaunchSupported, setAutoLaunch } from './auto-launch';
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
      label: paused ? `提醒已暂停（至 ${formatViewTime(settings.reminderPausedUntil)}）` : '暂停提醒',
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
    },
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

  // Single click brings the window up; double click goes straight to the
  // in-app reminder center. Windows emits `click` before `double-click`, so the
  // single-click action waits briefly to see whether a second click follows.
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
    sendToRenderer('reminder:open-center', null);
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
