import { BrowserWindow } from 'electron';

let mainWindow: BrowserWindow | null = null;
let createWindowFactory: (() => BrowserWindow | null) | null = null;
let quitting = false;

export function setMainWindow(win: BrowserWindow | null) {
  mainWindow = win;
}

export function getMainWindow(): BrowserWindow | null {
  return mainWindow;
}

export function setWindowFactory(factory: () => BrowserWindow | null) {
  createWindowFactory = factory;
}

export function showMainWindow() {
  if (!mainWindow) {
    // The window factory shows the window after `ready-to-show`.
    mainWindow = createWindowFactory?.() ?? null;
    return;
  }
  const w = mainWindow;
  if (w.isMinimized()) w.restore();
  w.show();
  w.focus();
}

export function hideMainWindow() {
  mainWindow?.hide();
}

export function setQuitting(value: boolean) {
  quitting = value;
}

export function isQuitting(): boolean {
  return quitting;
}

/**
 * Send a payload to the renderer, waiting for the window to finish loading when
 * it was just re-created.
 */
export function sendToRenderer(channel: string, payload: unknown) {
  const w = mainWindow;
  if (!w) return;
  if (w.webContents.isLoadingMainFrame()) {
    w.webContents.once('did-finish-load', () => {
      if (!w.isDestroyed()) w.webContents.send(channel, payload);
    });
    return;
  }
  w.webContents.send(channel, payload);
}
