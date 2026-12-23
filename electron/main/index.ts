import { app, BrowserWindow, shell, ipcMain, protocol, Notification } from 'electron';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { registerTodosIpc } from './ipc/todos';
import { registerSettingsIpc, getSettings } from './ipc/settings';
import { registerAssetsIpc } from './ipc/assets';
import { registerSyncIpc } from './ipc/sync';
import { registerUpdaterIpc } from './ipc/updater';
import { registerRemindersIpc } from './ipc/reminders';
import { registerAuthIpc } from './ipc/auth';
import { initUpdater } from './services/updater';
import { syncEngine } from './services/sync-engine';
import { vaultWatcher } from './services/file-watcher';
import { startReminders, stopReminders, restartReminders, tickNow } from './services/reminders';
import { createTray, destroyTray, isTrayReady } from './services/tray';
import {
  noteActivity,
  setSessionUnlocked,
  startLockWatcher,
  stopLockWatcher
} from './services/lock-manager';
import {
  getMainWindow,
  isQuitting,
  setMainWindow,
  setQuitting,
  setWindowFactory,
  showMainWindow
} from './services/window-manager';
import fsp from 'node:fs/promises';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'todoba-asset',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      bypassCSP: false
    }
  }
]);

const __dirname = path.dirname(fileURLToPath(import.meta.url));

process.env.APP_ROOT = path.join(__dirname, '../..');

export const VITE_DEV_SERVER_URL = process.env['VITE_DEV_SERVER_URL'];
export const MAIN_DIST = path.join(process.env.APP_ROOT, 'out/main');
export const RENDERER_DIST = path.join(process.env.APP_ROOT, 'out/renderer');
export const PRELOAD_DIST = path.join(process.env.APP_ROOT, 'out/preload');

process.env.VITE_PUBLIC = VITE_DEV_SERVER_URL
  ? path.join(process.env.APP_ROOT, 'src')
  : RENDERER_DIST;

const START_HIDDEN = process.argv.includes('--hidden');

if (process.platform === 'win32') {
  app.setAppUserModelId('com.todoba.app');
}

// Only one instance may run: autostart + a manual launch would otherwise create
// duplicate tray icons and duplicate reminders.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (app.isReady()) {
      showMainWindow();
    } else {
      void app.whenReady().then(() => showMainWindow());
    }
  });
  boot();
}

let win: BrowserWindow | null = null;
let trayHintShown = false;
let hintNotification: Notification | null = null;

ipcMain.handle('ping', () => 'pong from TodoBa main process');
ipcMain.handle('app:version', () => app.getVersion());
ipcMain.handle('app:quit', () => {
  // 登录页「退出」= 直接结束进程，不走关闭到托盘
  setQuitting(true);
  app.quit();
});

ipcMain.handle('window:minimize', () => {
  BrowserWindow.getFocusedWindow()?.minimize();
});
ipcMain.handle('window:maximize', async () => {
  const w = BrowserWindow.getFocusedWindow();
  if (!w) return false;
  if (w.isMaximized()) w.unmaximize();
  else w.maximize();
  return w.isMaximized();
});
ipcMain.handle('window:isMaximized', () => BrowserWindow.getFocusedWindow()?.isMaximized() ?? false);
ipcMain.handle('window:close', () => {
  BrowserWindow.getFocusedWindow()?.close();
});
ipcMain.handle('window:setLockedMode', (_e, { locked }: { locked: boolean }) => {
  const w = BrowserWindow.fromWebContents(_e.sender) ?? win;
  if (!w || w.isDestroyed()) return false;
  setSessionUnlocked(!locked);
  const size = locked ? LOGIN_WINDOW : MAIN_WINDOW;
  w.setMinimumSize(size.minWidth, size.minHeight);
  // 最大化/全屏时先不动尺寸，等取消后再恢复；普通状态下直接切到目标尺寸
  if (!w.isMaximized() && !w.isFullScreen()) {
    w.setSize(size.width, size.height, true);
    w.center();
  }
  return true;
});

// 渲染端节流上报的键鼠活动，用于「无操作自动锁定」计时。
ipcMain.on('activity:ping', () => {
  noteActivity();
});

registerSettingsIpc({
  onVaultChange: (vaultPath) => {
    vaultWatcher.start(vaultPath);
    void restartReminders(vaultPath);
  },
  onReminderChange: () => {
    void tickNow();
  }
});
registerTodosIpc();
registerAssetsIpc();
registerSyncIpc();
registerUpdaterIpc();
registerRemindersIpc();
registerAuthIpc();

async function ensureDefaultVault() {
  const { vaultPath } = getSettings();
  await fsp.mkdir(vaultPath, { recursive: true });
  await fsp.mkdir(path.join(vaultPath, 'assets'), { recursive: true });
  return vaultPath;
}

const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon'
};

function registerAssetProtocol() {
  protocol.handle('todoba-asset', async (request) => {
    try {
      const url = new URL(request.url);
      console.log('[asset] request:', request.url, 'host:', url.host, 'pathname:', url.pathname);
      let rel = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
      if (url.host && url.host !== 'local' && !rel) {
        rel = decodeURIComponent(url.host + url.pathname);
      }
      const { vaultPath } = getSettings();
      const resolvedBase = path.resolve(vaultPath);
      const resolved = path.resolve(resolvedBase, rel);
      console.log('[asset] resolved:', resolved, 'base:', resolvedBase);
      if (resolved !== resolvedBase && !resolved.startsWith(resolvedBase + path.sep)) {
        return new Response('Forbidden', { status: 403 });
      }
      const data = await fsp.readFile(resolved);
      const ext = path.extname(resolved).toLowerCase();
      const mime = MIME[ext] || 'application/octet-stream';
      console.log('[asset] serving:', resolved, 'mime:', mime, 'bytes:', data.length);
      return new Response(data, {
        status: 200,
        headers: {
          'Content-Type': mime,
          'Cache-Control': 'no-cache',
          'Access-Control-Allow-Origin': '*'
        }
      });
    } catch (e) {
      console.error('[asset] error:', e);
      return new Response('Not found: ' + (e as Error).message, { status: 404 });
    }
  });
  console.log('[asset] protocol registered');
}

// 锁定态窗口收缩成紧凑登录窗，解锁后恢复主窗口尺寸。
// 每次启动都处于锁定态（设置账号或登录），所以窗口创建时直接用登录窗尺寸，避免先闪出大窗。
const LOGIN_WINDOW = { width: 400, height: 560, minWidth: 360, minHeight: 480 };
const MAIN_WINDOW = { width: 1280, height: 820, minWidth: 960, minHeight: 640 };

function createWindow(forceShow = false): BrowserWindow {
  const shouldShow = forceShow || !START_HIDDEN;
  win = new BrowserWindow({
    width: LOGIN_WINDOW.width,
    height: LOGIN_WINDOW.height,
    minWidth: LOGIN_WINDOW.minWidth,
    minHeight: LOGIN_WINDOW.minHeight,
    title: 'TodoBa',
    backgroundColor: '#f6f1e1',
    titleBarStyle: 'hidden',
    titleBarOverlay: false,
    frame: false,
    show: false,
    webPreferences: {
      preload: path.join(PRELOAD_DIST, 'index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  setMainWindow(win);

  if (shouldShow) {
    win.once('ready-to-show', () => {
      win?.show();
    });
  }

  if (VITE_DEV_SERVER_URL) {
    win.loadURL(VITE_DEV_SERVER_URL);
    if (shouldShow) win.webContents.openDevTools({ mode: 'detach' });
  } else {
    win.loadFile(path.join(RENDERER_DIST, 'index.html'));
  }

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https?:|mailto:)/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, url) => {
    event.preventDefault();
    if (/^(https?:|mailto:)/i.test(url)) shell.openExternal(url);
  });

  win.on('close', (event) => {
    if (isQuitting()) return;
    if (!getSettings().closeToTray || !isTrayReady()) return;

    event.preventDefault();
    win?.hide();

    if (!trayHintShown) {
      trayHintShown = true;
      showTrayHint();
    }
  });

  win.on('closed', () => {
    win = null;
    setMainWindow(null);
  });

  return win;
}

function showTrayHint() {
  if (!Notification.isSupported()) return;
  try {
    hintNotification = new Notification({
      title: 'TodoBa 仍在运行',
      body: '已最小化到托盘，提醒会继续生效。右键托盘图标可以退出。',
      silent: true
    });
    hintNotification.on('close', () => {
      hintNotification = null;
    });
    hintNotification.show();
  } catch {
    hintNotification = null;
  }
}

setWindowFactory(() => createWindow(true));

async function boot() {
  await app.whenReady();
  const vaultPath = await ensureDefaultVault();
  registerAssetProtocol();
  vaultWatcher.start(vaultPath);
  syncEngine.refreshConfigState();
  createWindow();
  createTray();
  startLockWatcher();
  await startReminders(vaultPath);
  if (!VITE_DEV_SERVER_URL) initUpdater();
}

app.on('before-quit', () => {
  setQuitting(true);
});

app.on('will-quit', () => {
  stopReminders();
  stopLockWatcher();
  destroyTray();
  vaultWatcher.stop();
});

app.on('window-all-closed', () => {
  if (getSettings().closeToTray && isTrayReady()) return;
  vaultWatcher.stop();
  if (process.platform !== 'darwin') {
    app.quit();
    win = null;
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow(true);
    return;
  }
  if (!getMainWindow()?.isVisible()) showMainWindow();
});
