import fs from 'node:fs/promises';
import path from 'node:path';
import { BrowserWindow } from 'electron';
import type { Todo, Quadrant, Status, Priority } from '../types/todo';
import { readTodoFile } from './markdown-parser';
import { writeTodoAtomic, deleteTodoFile, serializeTodo } from './markdown-writer';
import { saveVersion } from './history';
import { newId } from './id';
import { getSettings } from '../ipc/settings';
import { vaultWatcher } from './file-watcher';
import { emitTodoChanged, emitTodoDeleted } from './todo-events';

export async function ensureVault(): Promise<string> {
  const { vaultPath } = getSettings();
  await fs.mkdir(vaultPath, { recursive: true });
  return vaultPath;
}

export async function listTodos(): Promise<Todo[]> {
  const dir = await ensureVault();
  let entries: string[] = [];
  try {
    entries = await fs.readdir(dir);
  } catch {
    return [];
  }
  const mdFiles = entries.filter((f) => f.endsWith('.md') && !f.endsWith('.tmp'));
  const todos: Todo[] = [];
  for (const f of mdFiles) {
    const id = path.basename(f, '.md');
    const todo = await readTodoFile(path.join(dir, f), id);
    if (todo) todos.push(todo);
  }
  return todos;
}

export async function readTodo(id: string): Promise<Todo | null> {
  const dir = await ensureVault();
  return readTodoFile(path.join(dir, `${id}.md`), id);
}

function now(): string {
  return new Date().toISOString();
}

function normalizeRemind(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  return Number.isNaN(new Date(value).getTime()) ? undefined : value;
}

export async function createTodo(data: Partial<Todo>): Promise<Todo> {
  const dir = await ensureVault();
  const id = data.id || newId();
  const ts = now();
  const todo: Todo = {
    id,
    title: data.title || '新事项',
    quadrant: (data.quadrant as Quadrant) || 'q2',
    status: (data.status as Status) || 'todo',
    priority: (data.priority as Priority) || 'medium',
    progress: typeof data.progress === 'number' ? data.progress : 0,
    due: data.due,
    remind: normalizeRemind(data.remind),
    tags: Array.isArray(data.tags) ? data.tags : [],
    body: data.body || '',
    created: ts,
    updated: ts
  };
  await writeTodoAtomic(dir, todo);
  vaultWatcher.markWrote(id);
  emitTodoChanged(id);
  return todo;
}

interface UpdateOptions {
  /** Push a vault:changed event to the renderer (used by tray actions). */
  broadcast?: boolean;
}

export async function updateTodo(
  id: string,
  patch: Partial<Todo>,
  options: UpdateOptions = {}
): Promise<Todo> {
  const dir = await ensureVault();
  const filePath = path.join(dir, `${id}.md`);
  const existing = await readTodoFile(filePath, id);
  if (!existing) throw new Error(`Todo ${id} not found`);

  const updated: Todo = { ...existing, ...patch, id, updated: now() };
  // 进度只能在「进行中」状态下修改；状态切换（如标记完成/待办）可同时写入配套进度
  if (
    patch.progress !== undefined &&
    patch.status === undefined &&
    existing.status !== 'in-progress'
  ) {
    updated.progress = existing.progress;
  }
  if (patch.remind !== undefined) {
    updated.remind = normalizeRemind(patch.remind);
  }

  try {
    const oldRaw = await fs.readFile(filePath, 'utf8');
    const newRaw = serializeTodo(updated);
    if (oldRaw.trim() !== newRaw.trim()) {
      await saveVersion(dir, id, oldRaw);
    }
  } catch {
    /* snapshot is best-effort */
  }

  await writeTodoAtomic(dir, updated);
  vaultWatcher.markWrote(id);
  emitTodoChanged(id);
  if (options.broadcast) broadcastVaultChanged('change', id);
  return updated;
}

export async function deleteTodo(id: string, options: UpdateOptions = {}): Promise<void> {
  const dir = await ensureVault();
  await deleteTodoFile(dir, id);
  vaultWatcher.markWrote(id);
  emitTodoDeleted(id);
  if (options.broadcast) broadcastVaultChanged('unlink', id);
}

export async function batchUpdate(ids: string[], patch: Partial<Todo>): Promise<Todo[]> {
  const results: Todo[] = [];
  for (const id of ids) {
    try {
      results.push(await updateTodo(id, patch));
    } catch {
      /* skip missing todos */
    }
  }
  return results;
}

export function broadcastVaultChanged(type: 'add' | 'change' | 'unlink', id: string) {
  for (const w of BrowserWindow.getAllWindows()) {
    w.webContents.send('vault:changed', { type, id });
  }
}
