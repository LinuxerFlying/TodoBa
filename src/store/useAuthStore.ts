import { create } from 'zustand';

export type AuthPhase = 'checking' | 'setup' | 'login' | 'ready';

interface AuthStatus {
  configured: boolean;
  username: string | null;
  lastLoginAt: string | null;
}

interface AuthState {
  phase: AuthPhase;
  username: string;
  lastLoginAt: string | null;
  error: string | null;
  busy: boolean;
  init: () => Promise<void>;
  login: (password: string) => Promise<boolean>;
  setup: (username: string, password: string) => Promise<boolean>;
  reset: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  phase: 'checking',
  username: '',
  lastLoginAt: null,
  error: null,
  busy: false,

  init: async () => {
    if (get().phase === 'ready') return;
    try {
      const status = (await window.api.auth.status()) as AuthStatus;
      if (status?.configured && status.username) {
        set({
          phase: 'login',
          username: status.username,
          lastLoginAt: status.lastLoginAt,
          error: null
        });
      } else {
        set({ phase: 'setup', username: '', lastLoginAt: null, error: null });
      }
    } catch (e) {
      set({ phase: 'setup', error: '读取本地账号失败：' + String(e) });
    }
  },

  login: async (password) => {
    set({ busy: true, error: null });
    try {
      const res = (await window.api.auth.login(get().username, password)) as {
        ok: boolean;
        error?: string;
      };
      if (!res?.ok) {
        set({ busy: false, error: res?.error || '登录失败' });
        return false;
      }
      set({ phase: 'ready', busy: false, error: null });
      return true;
    } catch (e) {
      set({ busy: false, error: '登录失败：' + String(e) });
      return false;
    }
  },

  setup: async (username, password) => {
    set({ busy: true, error: null });
    try {
      const res = (await window.api.auth.setup(username, password)) as {
        ok: boolean;
        error?: string;
      };
      if (!res?.ok) {
        set({ busy: false, error: res?.error || '创建账号失败' });
        return false;
      }
      set({ phase: 'ready', username: username.trim(), busy: false, error: null });
      return true;
    } catch (e) {
      set({ busy: false, error: '创建账号失败：' + String(e) });
      return false;
    }
  },

  reset: async () => {
    set({ busy: true, error: null });
    try {
      await window.api.auth.reset();
      set({ phase: 'setup', username: '', lastLoginAt: null, busy: false, error: null });
    } catch (e) {
      set({ busy: false, error: '重置失败：' + String(e) });
    }
  }
}));
