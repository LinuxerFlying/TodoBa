import { ipcMain, dialog } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Todo } from '../types/todo';
import { readTodoFile, parseTodoFile } from '../services/markdown-parser';
import { writeTodoAtomic } from '../services/markdown-writer';
import { listVersions, readVersion, saveVersion } from '../services/history';
import {
  batchUpdate,
  createTodo,
  deleteTodo,
  ensureVault,
  listTodos,
  updateTodo
} from '../services/todo-files';
import { emitTodoChanged } from '../services/todo-events';
import { vaultWatcher } from '../services/file-watcher';

function now(): string {
  return new Date().toISOString();
}

export function registerTodosIpc() {
  ipcMain.handle('todos:list', async () => {
    return listTodos();
  });

  ipcMain.handle('todos:read', async (_e, { id }: { id: string }) => {
    const dir = await ensureVault();
    return readTodoFile(path.join(dir, `${id}.md`), id);
  });

  ipcMain.handle('todos:create', async (_e, { data }: { data: Partial<Todo> }) => {
    return createTodo(data);
  });

  ipcMain.handle('todos:update', async (_e, { id, patch }: { id: string; patch: Partial<Todo> }) => {
    return updateTodo(id, patch);
  });

  ipcMain.handle('todos:delete', async (_e, { id }: { id: string }) => {
    await deleteTodo(id);
    return { ok: true };
  });

  ipcMain.handle('todos:batchUpdate', async (_e, { ids, patch }: { ids: string[]; patch: Partial<Todo> }) => {
    return batchUpdate(ids, patch);
  });

  ipcMain.handle('vault:pick', async () => {
    const result = await dialog.showOpenDialog({
      title: '选择 TodoBa 数据目录',
      properties: ['openDirectory', 'createDirectory']
    });
    if (result.canceled || result.filePaths.length === 0) return { path: null };
    return { path: result.filePaths[0] };
  });

  ipcMain.handle('vault:scan', async () => {
    const dir = await ensureVault();
    const todos = await listTodos();
    return { path: dir, count: todos.length };
  });

  ipcMain.handle('todos:versions', async (_e, { id }: { id: string }) => {
    const dir = await ensureVault();
    return listVersions(dir, id);
  });

  ipcMain.handle('todos:readVersion', async (_e, { id, version }: { id: string; version: string }) => {
    const dir = await ensureVault();
    const raw = await readVersion(dir, id, version);
    const parsed = parseTodoFile(raw, id);
    return { raw, meta: parsed };
  });

  ipcMain.handle('todos:rollback', async (_e, { id, version }: { id: string; version: string }) => {
    const dir = await ensureVault();
    const filePath = path.join(dir, `${id}.md`);
    // Snapshot current state first so rollback is reversible
    try {
      const current = await fs.readFile(filePath, 'utf8');
      if (current.trim()) await saveVersion(dir, id, current);
    } catch {
      /* current may not exist yet */
    }
    // Read the target version and write it back as current
    const raw = await readVersion(dir, id, version);
    const parsed = parseTodoFile(raw, id);
    // Preserve the original `created` timestamp if it existed; otherwise use now
    const created =
      typeof parsed.created === 'string' && parsed.created
        ? parsed.created
        : (await readTodoFile(filePath, id))?.created || now();
    const restored: Todo = {
      ...(parsed as Todo),
      id,
      created,
      updated: now()
    };
    await writeTodoAtomic(dir, restored);
    vaultWatcher.markWrote(id);
    emitTodoChanged(id);
    return restored;
  });
}
