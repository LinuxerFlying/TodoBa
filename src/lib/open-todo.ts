import { useTodoStore } from '../store/useTodoStore';
import { useUiStore } from '../store/useUiStore';

/** Select a todo and reveal the editor panel (used by notifications/tray). */
export function openTodo(id: string) {
  useTodoStore.getState().select(id);
  useUiStore.setState({ editorOpen: true });
}
