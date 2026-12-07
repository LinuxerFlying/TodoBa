import { app } from 'electron';

/** Login items are only registered for packaged builds (dev uses electron.exe). */
export function isAutoLaunchSupported(): boolean {
  return app.isPackaged;
}

export function getAutoLaunch(): boolean {
  if (!app.isPackaged) return false;
  try {
    return app.getLoginItemSettings().openAtLogin;
  } catch {
    return false;
  }
}

export function setAutoLaunch(enabled: boolean): boolean {
  if (!app.isPackaged) return false;
  try {
    app.setLoginItemSettings({
      openAtLogin: enabled,
      args: enabled ? ['--hidden'] : []
    });
    return app.getLoginItemSettings().openAtLogin;
  } catch {
    return false;
  }
}
