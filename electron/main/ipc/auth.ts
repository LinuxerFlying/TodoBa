import { ipcMain } from 'electron';
import { getAuthStatus, login, resetAccount, setupAccount } from '../services/auth';

const FAIL_DELAY_MS = 400;

export function registerAuthIpc() {
  ipcMain.handle('auth:status', () => getAuthStatus());

  ipcMain.handle(
    'auth:setup',
    (_e, { username, password }: { username: string; password: string }) =>
      setupAccount(username, password)
  );

  ipcMain.handle(
    'auth:login',
    async (_e, { username, password }: { username: string; password: string }) => {
      const result = login(username, password);
      // 失败时稍微延迟，避免被脚本高速爆破
      if (!result.ok) await new Promise((r) => setTimeout(r, FAIL_DELAY_MS));
      return result;
    }
  );

  ipcMain.handle('auth:reset', () => resetAccount());
}
