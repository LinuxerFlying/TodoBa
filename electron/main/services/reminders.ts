import { Notification, powerMonitor } from 'electron';
import Store from 'electron-store';
import { EventEmitter } from 'node:events';
import type { Todo, Status } from '../types/todo';
import { getSettings } from '../ipc/settings';
import { listTodos, readTodo, updateTodo } from './todo-files';
import { todoEvents } from './todo-events';
import { vaultWatcher } from './file-watcher';
import { sendToRenderer, getMainWindow, showMainWindow } from './window-manager';

export type ReminderState = 'due' | 'snoozed' | 'today' | 'upcoming';

export interface ReminderView {
  id: string;
  title: string;
  remindAt: string;
  nextAt: string;
  state: ReminderState;
}

interface RuntimeEntry {
  remindAt: string;
  lastNotifiedAt: string | null;
  snoozedUntil: string | null;
}

interface ReminderStoreShape {
  vaultPath: string;
  items: Record<string, RuntimeEntry>;
}

const store = new Store<ReminderStoreShape>({
  name: 'todoba-reminders',
  defaults: { vaultPath: '', items: {} }
});

const emitter = new EventEmitter();
const cache = new Map<string, Todo>();
const activeNotifications = new Set<Notification>();

const TICK_MS = 30_000;
const STARTUP_GRACE_MS = 15 * 60_000;
const RESUME_GRACE_MS = 12 * 60 * 60_000;

let started = false;
let timer: NodeJS.Timeout | null = null;
let tickSoonTimer: NodeJS.Timeout | null = null;
let nextTimer: NodeJS.Timeout | null = null;
let eventsBound = false;

function isActive(status: Status): boolean {
  return status === 'todo' || status === 'in-progress';
}

function parseMs(value?: string | null): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

function isSameLocalDay(a: number, b: number): boolean {
  const da = new Date(a);
  const db = new Date(b);
  return (
    da.getFullYear() === db.getFullYear() &&
    da.getMonth() === db.getMonth() &&
    da.getDate() === db.getDate()
  );
}

function getItems(): Record<string, RuntimeEntry> {
  return store.get('items') || {};
}

function saveItems(items: Record<string, RuntimeEntry>) {
  store.set('items', items);
}

function isPaused(): boolean {
  const until = getSettings().reminderPausedUntil;
  const ms = parseMs(until);
  return ms !== null && ms > Date.now();
}

function ensureVaultState(vaultPath: string) {
  if (store.get('vaultPath') !== vaultPath) {
    store.set('vaultPath', vaultPath);
    store.set('items', {});
  }
}

function getOrCreateEntry(
  todo: Todo,
  items: Record<string, RuntimeEntry>
): { entry: RuntimeEntry; created: boolean } {
  const remindAt = todo.remind || '';
  const current = items[todo.id];
  if (current && current.remindAt === remindAt) {
    return { entry: current, created: false };
  }
  const entry: RuntimeEntry = {
    remindAt,
    lastNotifiedAt: null,
    snoozedUntil: null
  };
  items[todo.id] = entry;
  return { entry, created: true };
}

async function reloadAll() {
  const todos = await listTodos();
  cache.clear();
  for (const todo of todos) cache.set(todo.id, todo);

  // Drop runtime entries for todos that no longer exist or no longer remind.
  const items = getItems();
  let dirty = false;
  for (const id of Object.keys(items)) {
    const todo = cache.get(id);
    if (!todo || !todo.remind) {
      delete items[id];
      dirty = true;
    }
  }
  if (dirty) saveItems(items);
  emitUpdated();
}

async function refreshTodo(id: string) {
  if (!started) return;
  const todo = await readTodo(id);
  if (todo) {
    cache.set(id, todo);
    // Clearing the `remind` field must also forget its runtime state, otherwise
    // re-adding the same reminder time would be considered already notified.
    if (!todo.remind) {
      const items = getItems();
      if (items[id]) {
        delete items[id];
        saveItems(items);
      }
    }
  } else {
    await removeTodo(id);
  }
  emitUpdated();
  scheduleTickSoon();
}

async function removeTodo(id: string) {
  cache.delete(id);
  const items = getItems();
  if (items[id]) {
    delete items[id];
    saveItems(items);
  }
  emitUpdated();
}

function bindEvents() {
  if (eventsBound) return;
  eventsBound = true;

  todoEvents.on('changed', (id: string) => {
    void refreshTodo(id);
  });
  todoEvents.on('deleted', (id: string) => {
    void removeTodo(id);
  });
  todoEvents.on('reload', () => {
    void reloadAll();
  });
  vaultWatcher.onLocalChange((type, id) => {
    if (type === 'unlink') void removeTodo(id);
    else void refreshTodo(id);
  });
  powerMonitor.on('resume', () => {
    void tick({ resume: true });
  });
}

export async function startReminders(vaultPath: string) {
  ensureVaultState(vaultPath);
  bindEvents();
  started = true;
  if (!timer) {
    timer = setInterval(() => {
      void tick();
    }, TICK_MS);
  }
  await reloadAll();
  await tick({ startup: true });
}

export async function restartReminders(vaultPath: string) {
  stopReminders();
  cache.clear();
  ensureVaultState(vaultPath);
  await startReminders(vaultPath);
}

export function stopReminders() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
  if (tickSoonTimer) {
    clearTimeout(tickSoonTimer);
    tickSoonTimer = null;
  }
  clearNextTimer();
  started = false;
}

export function onRemindersUpdated(cb: () => void): () => void {
  emitter.on('updated', cb);
  return () => emitter.off('updated', cb);
}

function emitUpdated() {
  emitter.emit('updated');
}

function scheduleTickSoon() {
  if (tickSoonTimer) return;
  tickSoonTimer = setTimeout(() => {
    tickSoonTimer = null;
    void tick();
  }, 1500);
}

function clearNextTimer() {
  if (nextTimer) {
    clearTimeout(nextTimer);
    nextTimer = null;
  }
}

/**
 * Wake up exactly when the next reminder is due. The 30s interval alone would
 * deliver reminders up to half a minute late; this keeps them on time while the
 * interval stays as a safety net for clock changes and missed timers.
 */
function scheduleNext() {
  clearNextTimer();
  if (!started) return;

  const now = Date.now();
  const items = getItems();
  let earliest = Infinity;

  for (const todo of cache.values()) {
    if (!todo.remind || !isActive(todo.status)) continue;
    const remindMs = parseMs(todo.remind);
    if (remindMs === null) continue;
    const entry = items[todo.id];
    const snoozedMs =
      entry && entry.remindAt === todo.remind ? parseMs(entry.snoozedUntil) : null;
    const nextMs = snoozedMs ?? remindMs;
    if (nextMs > now && nextMs < earliest) earliest = nextMs;
  }

  if (!Number.isFinite(earliest)) return;
  // +150ms so the wall clock has definitely passed the target when we wake up.
  const delay = Math.max(50, Math.min(earliest - now + 150, 24 * 60 * 60_000));
  nextTimer = setTimeout(() => {
    nextTimer = null;
    void tick();
  }, delay);
}

export function listReminderViews(): ReminderView[] {
  const now = Date.now();
  const items = getItems();
  const views: ReminderView[] = [];

  for (const todo of cache.values()) {
    if (!todo.remind || !isActive(todo.status)) continue;
    const remindMs = parseMs(todo.remind);
    if (remindMs === null) continue;

    const raw = items[todo.id];
    const entry = raw && raw.remindAt === todo.remind ? raw : null;
    const snoozedMs = entry?.snoozedUntil ? parseMs(entry.snoozedUntil) : null;
    const nextMs = snoozedMs !== null && snoozedMs > now ? snoozedMs : remindMs;

    let state: ReminderState;
    if (nextMs <= now) state = 'due';
    else if (snoozedMs !== null && snoozedMs > now) state = 'snoozed';
    else if (isSameLocalDay(nextMs, now)) state = 'today';
    else state = 'upcoming';

    views.push({
      id: todo.id,
      title: todo.title,
      remindAt: todo.remind,
      nextAt: new Date(nextMs).toISOString(),
      state
    });
  }

  return views.sort((a, b) => Date.parse(a.nextAt) - Date.parse(b.nextAt));
}

export function getDueCount(): number {
  return listReminderViews().filter((v) => v.state === 'due').length;
}

interface TickOptions {
  startup?: boolean;
  resume?: boolean;
}

async function tick(options: TickOptions = {}) {
  if (!started) return;

  const settings = getSettings();
  if (!settings.reminderEnabled || isPaused()) {
    // Nothing will fire while paused; drop the precise timer and let the
    // settings change (or the 30s interval) restart it.
    clearNextTimer();
    emitUpdated();
    return;
  }

  const items = getItems();
  const now = Date.now();
  const grace = options.startup
    ? STARTUP_GRACE_MS
    : options.resume
      ? RESUME_GRACE_MS
      : Infinity;

  const due: Todo[] = [];
  let dirty = false;

  for (const todo of cache.values()) {
    if (!todo.remind || !isActive(todo.status)) continue;
    const remindMs = parseMs(todo.remind);
    if (remindMs === null) continue;

    const { entry, created } = getOrCreateEntry(todo, items);
    if (created) dirty = true;

    const snoozedMs = parseMs(entry.snoozedUntil);
    const nextMs = snoozedMs ?? remindMs;
    if (now < nextMs) continue;

    const lastMs = parseMs(entry.lastNotifiedAt);
    if (lastMs !== null && lastMs >= nextMs) continue;

    // Missed far beyond the grace window: keep it in the tray list, but do not
    // pop a stale notification every time the app starts.
    if (now - nextMs > grace) {
      entry.lastNotifiedAt = new Date(now).toISOString();
      dirty = true;
      continue;
    }

    due.push(todo);
  }

  if (due.length > 0) {
    for (const todo of due) {
      const { entry } = getOrCreateEntry(todo, items);
      entry.lastNotifiedAt = new Date(now).toISOString();
      entry.snoozedUntil = null;
      dirty = true;
    }
    persistAndNotify(due, settings.reminderSound);
  }

  if (dirty) saveItems(items);
  emitUpdated();
  scheduleNext();
}

function persistAndNotify(due: Todo[], sound: boolean) {
  const win = getMainWindow();
  const focused = Boolean(win && win.isVisible() && win.isFocused());

  if (!focused && Notification.isSupported()) {
    const single = due.length === 1;
    const title = 'TodoBa 待办提醒';
    const body = single
      ? `「${due[0].title}」到点了`
      : `有 ${due.length} 个事项到点了：${due
          .slice(0, 2)
          .map((t) => `「${t.title}」`)
          .join('、')}${due.length > 2 ? ' 等' : ''}`;

    const notification = new Notification({ title, body, silent: !sound });
    activeNotifications.add(notification);
    const cleanup = () => activeNotifications.delete(notification);

    notification.on('close', cleanup);
    notification.on('failed', cleanup);
    notification.on('click', () => {
      showMainWindow();
      if (single) sendToRenderer('reminder:open', { id: due[0].id });
      cleanup();
    });
    notification.show();
  }

  sendToRenderer(
    'reminder:fired',
    due.map((t) => ({ id: t.id, title: t.title, remind: t.remind }))
  );
}

export async function snoozeReminder(id: string, until: string): Promise<void> {
  const todo = cache.get(id) || (await readTodo(id));
  if (!todo || !todo.remind) return;
  if (parseMs(until) === null) return;

  const items = getItems();
  const { entry } = getOrCreateEntry(todo, items);
  entry.snoozedUntil = until;
  entry.lastNotifiedAt = null;
  saveItems(items);
  emitUpdated();
  scheduleTickSoon();
}

export async function completeReminder(id: string): Promise<void> {
  const updated = await updateTodo(id, { status: 'done', progress: 100 }, { broadcast: true });
  // Keep the cache in sync before returning so the reminder center re-lists
  // immediately instead of waiting for the watcher round trip.
  cache.set(id, updated);
  emitUpdated();
  scheduleNext();
}

export async function clearReminder(id: string): Promise<void> {
  const updated = await updateTodo(id, { remind: undefined }, { broadcast: true });
  cache.set(id, updated);
  const items = getItems();
  if (items[id]) {
    delete items[id];
    saveItems(items);
  }
  emitUpdated();
  scheduleNext();
}

export function openReminder(id: string): void {
  showMainWindow();
  sendToRenderer('reminder:open', { id });
}

export function testNotification(): boolean {
  if (!Notification.isSupported()) return false;
  const sound = getSettings().reminderSound;
  const notification = new Notification({
    title: 'TodoBa 测试提醒',
    body: '通知工作正常，提醒会按时送达。',
    silent: !sound
  });
  activeNotifications.add(notification);
  const cleanup = () => activeNotifications.delete(notification);
  notification.on('close', cleanup);
  notification.on('failed', cleanup);
  notification.show();
  return true;
}

export async function tickNow(): Promise<void> {
  await tick();
}
