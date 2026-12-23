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
  lockReason: string | null;
  init: () => Promise<void>;
  login: (password: string) => Promise<boolean>;
  setup: (username: string, password: string) => Promise<boolean>;
  lock: (reason?: 'manual' | 'idle') => void;
  reset: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  phase: 'checking',
  username: '',
  lastLoginAt: null,
  error: null,
  busy: false,
  lockReason: null,

  init: async () => {
    if (get().phase === 'ready') return;
    try {
      const status = (await window.api.auth.status()) as AuthStatus;
      if (status?.configured && status.username) {
        set({
          phase: 'login',
          username: status.username,
          lastLoginAt: status.lastLoginAt,
          error: null,
          lockReason: null
        });
      } else {
        set({ phase: 'setup', username: '', lastLoginAt: null, error: null, lockReason: null });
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
      set({ phase: 'ready', busy: false, error: null, lockReason: null });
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
      set({ phase: 'ready', username: username.trim(), busy: false, error: null, lockReason: null });
      return true;
    } catch (e) {
      set({ busy: false, error: '创建账号失败：' + String(e) });
      return false;
    }
  },

  /**
   * 回到待登录状态（不结束进程）。来自托盘右键「锁定」或长时间无操作自动锁定。
   * 已设置账号时回到登录页；尚未设置账号时停留在设置页。
   */
  lock: (reason = 'manual') => {
    const { username } = get();
    set({
      phase: username ? 'login' : 'setup',
      busy: false,
      error: null,
      lockReason: reason === 'idle' ? '长时间未操作，已自动锁定，请重新登录' : null
    });
  },

  reset: async () => {
    set({ busy: true, error: null });
    try {
      await window.api.auth.reset();
      set({ phase: 'setup', username: '', lastLoginAt: null, busy: false, error: null, lockReason: null });
    } catch (e) {
      set({ busy: false, error: '重置失败：' + String(e) });
    }
  }
}));
