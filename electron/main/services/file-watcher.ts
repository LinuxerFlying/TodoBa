import chokidar, { type FSWatcher } from 'chokidar';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { BrowserWindow } from 'electron';

export type VaultChangeType = 'add' | 'change' | 'unlink';

export class VaultWatcher {
  private watcher: FSWatcher | null = null;
  private justWrote = new Set<string>();
  private paused = false;
  private emitter = new EventEmitter();

  start(dir: string) {
    this.stop();
    this.paused = false;
    // chokidar v4 dropped glob support, so watch the vault directory itself and
    // filter Markdown files in the handler instead of watching `${dir}/*.md`.
    this.watcher = chokidar.watch(dir, {
      ignoreInitial: true,
      persistent: true,
      depth: 0,
      ignored: /\.tmp$/,
      awaitWriteFinish: { stabilityThreshold: 150, pollInterval: 50 }
    });

    const handler = (type: VaultChangeType) => (filePath: string) => {
      if (!filePath.toLowerCase().endsWith('.md')) return;
      if (path.resolve(path.dirname(filePath)) !== path.resolve(dir)) return;
      const id = path.basename(filePath, path.extname(filePath));
      if (this.justWrote.has(id)) return;
      if (this.paused) return;
      this.emitter.emit('local-change', type, id);
      BrowserWindow.getAllWindows().forEach((w) => {
        w.webContents.send('vault:changed', { type, id });
      });
    };
    this.watcher.on('add', handler('add'));
    this.watcher.on('change', handler('change'));
    this.watcher.on('unlink', handler('unlink'));
  }

  stop() {
    this.watcher?.close().catch(() => undefined);
    this.watcher = null;
  }

  /** Suppress renderer notifications + local-change events while bulk sync writes land. */
  pause() {
    this.paused = true;
  }

  resume() {
    this.paused = false;
  }

  onLocalChange(cb: (type: VaultChangeType, id: string) => void): () => void {
    this.emitter.on('local-change', cb);
    return () => this.emitter.off('local-change', cb);
  }

  markWrote(id: string) {
    this.justWrote.add(id);
    setTimeout(() => this.justWrote.delete(id), 800);
  }
}

export const vaultWatcher = new VaultWatcher();
