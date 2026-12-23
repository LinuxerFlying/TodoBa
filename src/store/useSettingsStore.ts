import { create } from 'zustand';
import type { Theme } from '../types/todo';

interface SettingsState {
  theme: Theme;
  reminderDefaultTime: string;
  loaded: boolean;
  init: () => Promise<void>;
  setTheme: (t: Theme) => Promise<void>;
}

function applyTheme(t: Theme) {
  document.documentElement.dataset.theme = t;
}

export const useSettingsStore = create<SettingsState>((set) => ({
  theme: 'evernote',
  reminderDefaultTime: '09:00',
  loaded: false,
  init: async () => {
    const [theme, reminderDefaultTime] = await Promise.all([
      window.api.settings.get('theme') as Promise<Theme>,
      window.api.settings.get('reminderDefaultTime') as Promise<string>
    ]);
    applyTheme(theme || 'evernote');
    set({
      theme: theme || 'evernote',
      reminderDefaultTime: reminderDefaultTime || '09:00',
      loaded: true
    });
  },
  setTheme: async (t) => {
    applyTheme(t);
    set({ theme: t });
    await window.api.settings.set('theme', t);
  }
}));
