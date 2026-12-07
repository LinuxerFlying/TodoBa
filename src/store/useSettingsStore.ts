import { create } from 'zustand';
import type { Theme } from '../types/todo';

interface SettingsState {
  theme: Theme;
  vaultPath: string;
  reminderEnabled: boolean;
  reminderSound: boolean;
  reminderDefaultTime: string;
  closeToTray: boolean;
  loaded: boolean;
  init: () => Promise<void>;
  setTheme: (t: Theme) => Promise<void>;
  setVaultPath: (p: string) => Promise<void>;
  setReminderEnabled: (v: boolean) => Promise<void>;
  setReminderSound: (v: boolean) => Promise<void>;
  setReminderDefaultTime: (v: string) => Promise<void>;
  setCloseToTray: (v: boolean) => Promise<void>;
}

function applyTheme(t: Theme) {
  document.documentElement.dataset.theme = t;
}

export const useSettingsStore = create<SettingsState>((set) => ({
  theme: 'evernote',
  vaultPath: '',
  reminderEnabled: true,
  reminderSound: true,
  reminderDefaultTime: '09:00',
  closeToTray: true,
  loaded: false,
  init: async () => {
    const [theme, vaultPath, reminderEnabled, reminderSound, reminderDefaultTime, closeToTray] =
      await Promise.all([
        window.api.settings.get('theme') as Promise<Theme>,
        window.api.settings.get('vaultPath') as Promise<string>,
        window.api.settings.get('reminderEnabled') as Promise<boolean>,
        window.api.settings.get('reminderSound') as Promise<boolean>,
        window.api.settings.get('reminderDefaultTime') as Promise<string>,
        window.api.settings.get('closeToTray') as Promise<boolean>
      ]);
    applyTheme(theme || 'evernote');
    set({
      theme: theme || 'evernote',
      vaultPath: vaultPath || '',
      reminderEnabled: reminderEnabled ?? true,
      reminderSound: reminderSound ?? true,
      reminderDefaultTime: reminderDefaultTime || '09:00',
      closeToTray: closeToTray ?? true,
      loaded: true
    });
  },
  setTheme: async (t) => {
    applyTheme(t);
    set({ theme: t });
    await window.api.settings.set('theme', t);
  },
  setVaultPath: async (p) => {
    set({ vaultPath: p });
    await window.api.settings.set('vaultPath', p);
  },
  setReminderEnabled: async (v) => {
    set({ reminderEnabled: v });
    await window.api.settings.set('reminderEnabled', v);
  },
  setReminderSound: async (v) => {
    set({ reminderSound: v });
    await window.api.settings.set('reminderSound', v);
  },
  setReminderDefaultTime: async (v) => {
    set({ reminderDefaultTime: v });
    await window.api.settings.set('reminderDefaultTime', v);
  },
  setCloseToTray: async (v) => {
    set({ closeToTray: v });
    await window.api.settings.set('closeToTray', v);
  }
}));
