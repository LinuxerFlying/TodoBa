import { ipcMain } from 'electron';
import Store from 'electron-store';
import path from 'node:path';
import { app } from 'electron';

export interface Settings {
  theme: 'light' | 'dark' | 'eyecare' | 'evernote';
  vaultPath: string;
  reminderEnabled: boolean;
  reminderSound: boolean;
  reminderDefaultTime: string;
  closeToTray: boolean;
  /** ISO datetime; reminders are paused until then. Empty string = not paused. */
  reminderPausedUntil: string;
  /** Auto-lock after this many minutes without input. 0 = never lock. */
  autoLockMinutes: number;
}

const store = new Store<Settings>({
  name: 'todoba-settings',
  defaults: {
    theme: 'evernote',
    vaultPath: path.join(app.getPath('documents'), 'TodoBa'),
    reminderEnabled: true,
    reminderSound: true,
    reminderDefaultTime: '09:00',
    closeToTray: true,
    reminderPausedUntil: '',
    autoLockMinutes: 30
  }
});

export function getSettings(): Settings {
  return {
    theme: store.get('theme'),
    vaultPath: store.get('vaultPath'),
    reminderEnabled: store.get('reminderEnabled'),
    reminderSound: store.get('reminderSound'),
    reminderDefaultTime: store.get('reminderDefaultTime'),
    closeToTray: store.get('closeToTray'),
    reminderPausedUntil: store.get('reminderPausedUntil'),
    autoLockMinutes: store.get('autoLockMinutes')
  };
}

export function setSettings(partial: Partial<Settings>) {
  for (const key of Object.keys(partial) as (keyof Settings)[]) {
    const value = partial[key];
    if (value !== undefined) store.set(key, value as never);
  }
}

const REMINDER_KEYS: (keyof Settings)[] = [
  'reminderEnabled',
  'reminderSound',
  'reminderDefaultTime',
  'reminderPausedUntil'
];

interface RegisterOptions {
  onVaultChange?: (vaultPath: string) => void;
  /** Fired when a reminder-related setting changes from the renderer. */
  onReminderChange?: () => void;
}

let vaultChangeHandler: ((vaultPath: string) => void) | null = null;

/**
 * 修改数据目录并触发已注册的副作用（重启文件监听 / 提醒调度）。
 * 供托盘「数据目录 → 选择目录」使用；渲染端的 settings:set 走同样回调。
 */
export function applyVaultPath(vaultPath: string) {
  setSettings({ vaultPath });
  vaultChangeHandler?.(vaultPath);
}

export function registerSettingsIpc(options: RegisterOptions = {}) {
  vaultChangeHandler = options.onVaultChange ?? null;
  ipcMain.handle('settings:get', (_e, { key }: { key: keyof Settings }) => {
    return store.get(key);
  });
  ipcMain.handle('settings:set', (_e, { key, value }: { key: keyof Settings; value: unknown }) => {
    if (value === undefined) return { ok: false };
    store.set(key, value as never);
    if (key === 'vaultPath' && typeof value === 'string' && value) {
      options.onVaultChange?.(value);
    }
    if (REMINDER_KEYS.includes(key)) {
      options.onReminderChange?.();
    }
    return { ok: true };
  });
}
