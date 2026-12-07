import { app } from 'electron';

/** Passed to the login item so autostart launches straight into the tray. */
const HIDDEN_ARG = '--hidden';

/** Login items are only registered for packaged builds (dev uses electron.exe). */
export function isAutoLaunchSupported(): boolean {
  return app.isPackaged;
}

export function getAutoLaunch(): boolean {
  if (!app.isPackaged) return false;
  try {
    // On Windows `openAtLogin` compares the whole command line and therefore
    // reports false when the entry was registered with `--hidden` but read
    // without it. `executableWillLaunchAtLogin` ignores args and also accounts
    // for the Startup-apps toggle in Task Manager.
    return app.getLoginItemSettings().executableWillLaunchAtLogin;
  } catch {
    return false;
  }
}

export function setAutoLaunch(enabled: boolean): boolean {
  if (!app.isPackaged) return false;
  try {
    app.setLoginItemSettings({ openAtLogin: enabled, args: [HIDDEN_ARG] });
    return getAutoLaunch();
  } catch {
    return false;
  }
}
