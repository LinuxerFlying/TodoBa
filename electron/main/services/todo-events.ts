import { EventEmitter } from 'node:events';

/**
 * Lightweight event bus for todo file changes. The reminder scheduler and the
 * tray menu listen to these events so they do not need to poll the vault.
 */
export const todoEvents = new EventEmitter();

export function emitTodoChanged(id: string) {
  todoEvents.emit('changed', id);
}

export function emitTodoDeleted(id: string) {
  todoEvents.emit('deleted', id);
}

export function emitTodoReloaded() {
  todoEvents.emit('reload');
}
