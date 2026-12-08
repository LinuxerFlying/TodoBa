import { app, BrowserWindow } from 'electron';
import { autoUpdater } from 'electron-updater';

export type UpdaterStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'error';

export interface UpdaterState {
  status: UpdaterStatus;
  currentVersion: string;
  newVersion: string | null;
  releaseNotes: string | null;
  progress: number;
  error: string | null;
}

let initialized = false;
let state: UpdaterState = {
  status: 'idle',
  currentVersion: '',
  newVersion: null,
  releaseNotes: null,
  progress: 0,
  error: null
};

function broadcast() {
  const payload = { ...state };
  for (const w of BrowserWindow.getAllWindows()) {
    w.webContents.send('updater:state', payload);
  }
}

function patch(p: Partial<UpdaterState>) {
  state = { ...state, ...p };
  broadcast();
}

function decodeHtmlEntities(input: string): string {
  const named: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' '
  };
  return input
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&([a-z][a-z0-9]+);/gi, (match, name: string) => named[name.toLowerCase()] ?? match);
}

/**
 * GitHub Release 正文是 HTML（`<p>…</p>`），前端用 <pre> 显示，直接展示会露出标签。
 * 这里转成可读纯文本：列表项转 •、<br>/块级标签转换行、去掉其余标签、解码实体。
 */
function htmlToText(html: string): string {
  let text = html;
  text = text.replace(/<br\s*\/?>/gi, '\n');
  text = text.replace(/<li[^>]*>/gi, '• ');
  text = text.replace(/<\/(td|th)>/gi, '  ');
  text = text.replace(/<\/(p|div|h[1-6]|li|ul|ol|blockquote|pre|tr)>/gi, '\n');
  text = text.replace(/<[^>]*>/g, '');
  text = decodeHtmlEntities(text);
  return text
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function notesToText(notes: unknown): string | null {
  if (!notes) return null;
  const raw =
    typeof notes === 'string'
      ? notes
      : Array.isArray(notes)
        ? notes
            .map((n) => (typeof n === 'string' ? n : (n as { note?: string })?.note || ''))
            .join('\n')
        : '';
  const text = htmlToText(raw);
  return text || null;
}

export function initUpdater(): void {
  if (initialized) return;
  initialized = true;

  state = { ...state, currentVersion: app.getVersion() };

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = {
    info: (...a: unknown[]) => console.log('[updater]', ...a),
    warn: (...a: unknown[]) => console.warn('[updater]', ...a),
    error: (...a: unknown[]) => console.error('[updater]', ...a),
    debug: () => undefined
  };

  autoUpdater.on('checking-for-update', () => {
    patch({ status: 'checking', error: null });
  });

  autoUpdater.on('update-available', (info) => {
    patch({
      status: 'available',
      newVersion: info.version || null,
      releaseNotes: notesToText(info.releaseNotes),
      progress: 0,
      error: null
    });
  });

  autoUpdater.on('update-not-available', () => {
    patch({
      status: 'not-available',
      newVersion: null,
      releaseNotes: null,
      progress: 0,
      error: null
    });
  });

  autoUpdater.on('download-progress', (p) => {
    patch({
      status: 'downloading',
      progress: Math.round(p.percent || 0)
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    patch({
      status: 'downloaded',
      progress: 100,
      newVersion: info.version || state.newVersion,
      releaseNotes: notesToText(info.releaseNotes) ?? state.releaseNotes
    });
  });

  autoUpdater.on('error', (e: Error | null) => {
    patch({
      status: 'error',
      error: e?.message || '更新失败，请稍后再试'
    });
  });

  setTimeout(() => {
    autoUpdater.checkForUpdates().catch((e) => {
      console.error('[updater] startup check failed', e);
    });
  }, 10_000);
}

export async function checkNow(): Promise<UpdaterState> {
  await autoUpdater.checkForUpdates();
  return { ...state };
}

export async function downloadUpdate(): Promise<UpdaterState> {
  await autoUpdater.downloadUpdate();
  return { ...state };
}

export function quitAndInstall(): void {
  autoUpdater.quitAndInstall();
}

export function getUpdaterState(): UpdaterState {
  return { ...state };
}
