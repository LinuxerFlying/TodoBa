import { ipcMain } from 'electron';
import {
  clearReminder,
  completeReminder,
  listReminderViews,
  snoozeReminder,
  testNotification
} from '../services/reminders';
import { getAutoLaunch, isAutoLaunchSupported, setAutoLaunch } from '../services/auto-launch';

export function registerRemindersIpc() {
  ipcMain.handle('reminders:list', () => listReminderViews());

  ipcMain.handle('reminders:test', () => ({ ok: testNotification() }));

  ipcMain.handle('reminders:snooze', async (_e, { id, until }: { id: string; until: string }) => {
    await snoozeReminder(id, until);
    return { ok: true };
  });

  ipcMain.handle('reminders:complete', async (_e, { id }: { id: string }) => {
    await completeReminder(id);
    return { ok: true };
  });

  ipcMain.handle('reminders:clear', async (_e, { id }: { id: string }) => {
    await clearReminder(id);
    return { ok: true };
  });

  ipcMain.handle('app:getAutoLaunch', () => ({
    supported: isAutoLaunchSupported(),
    enabled: getAutoLaunch()
  }));

  ipcMain.handle('app:setAutoLaunch', (_e, { enabled }: { enabled: boolean }) => ({
    supported: isAutoLaunchSupported(),
    enabled: setAutoLaunch(Boolean(enabled))
  }));
}
