import { useEffect, useRef } from 'react';
import { AppLayout } from './components/layout/AppLayout';
import { LoginScreen } from './components/auth/LoginScreen';
import { useSettingsStore } from './store/useSettingsStore';
import { useTodoStore } from './store/useTodoStore';
import { useSyncStore } from './store/useSyncStore';
import { useUpdaterStore } from './store/useUpdaterStore';
import { useAuthStore } from './store/useAuthStore';
import { useHotkeys } from './hooks/useHotkeys';
import { useUiStore } from './store/useUiStore';
import { inMinutes } from './lib/date';
import { openTodo } from './lib/open-todo';
import toast from 'react-hot-toast';

type FiredReminder = { id: string; title: string };

function showReminderToast(items: FiredReminder[]) {
  const first = items[0];
  toast(
    (t) => (
      <div className="reminder-toast">
        <div className="reminder-toast-title">
          🔔 {items.length === 1 ? `「${first.title}」到点了` : `有 ${items.length} 个事项到点了`}
        </div>
        <div className="reminder-toast-actions">
          <button
            onClick={() => {
              openTodo(first.id);
              toast.dismiss(t.id);
            }}
          >
            查看
          </button>
          <button
            onClick={() => {
              items.forEach((item) => {
                void window.api.reminders.snooze(item.id, inMinutes(10)).catch(() => undefined);
              });
              toast.dismiss(t.id);
            }}
          >
            稍后 10 分钟
          </button>
          {items.length === 1 && (
            <button
              onClick={() => {
                void window.api.reminders.complete(first.id).catch(() => undefined);
                toast.dismiss(t.id);
              }}
            >
              完成
            </button>
          )}
        </div>
      </div>
    ),
    { duration: 10000 }
  );
}

function App() {
  const initSettings = useSettingsStore((s) => s.init);
  const initSync = useSyncStore((s) => s.init);
  const initUpdater = useUpdaterStore((s) => s.init);
  const loadAll = useTodoStore((s) => s.loadAll);
  const upsertOne = useTodoStore((s) => s.upsertOne);
  const removeOne = useTodoStore((s) => s.removeOne);
  const reloadOne = useTodoStore((s) => s.reloadOne);
  const error = useTodoStore((s) => s.error);

  const authPhase = useAuthStore((s) => s.phase);
  const initAuth = useAuthStore((s) => s.init);
  const unlocked = authPhase === 'ready';
  // 锁定期间收到的「打开某条提醒 / 打开提醒中心 / 云同步设置」请求，登录后再执行。
  const pendingOpenIdRef = useRef<string | null>(null);
  const pendingCenterRef = useRef(false);
  const pendingSyncRef = useRef(false);

  useHotkeys();

  useEffect(() => {
    void initAuth();
  }, [initAuth]);

  // 主进程发起的锁定（托盘右键「锁定」/ 无操作自动锁定）：回到登录页。
  useEffect(() => {
    const offLock = window.api.app.onLockRequest((payload) => {
      const reason = (payload as { reason?: 'manual' | 'idle' } | null)?.reason;
      useUiStore.getState().setReminderCenterOpen(false);
      useAuthStore.getState().lock(reason === 'idle' ? 'idle' : 'manual');
    });
    return offLock;
  }, []);

  // 节流上报键鼠活动，主进程据此判断「无操作」时长并自动锁定。
  useEffect(() => {
    const ACTIVITY_EVENTS = ['mousemove', 'mousedown', 'keydown', 'wheel', 'touchstart'] as const;
    let last = 0;
    const ping = () => {
      const now = Date.now();
      if (now - last < 15_000) return;
      last = now;
      window.api.activity.ping();
    };
    ACTIVITY_EVENTS.forEach((name) =>
      window.addEventListener(name, ping, { passive: true } as AddEventListenerOptions)
    );
    window.addEventListener('focus', ping);
    window.addEventListener('blur', ping);
    return () => {
      ACTIVITY_EVENTS.forEach((name) => window.removeEventListener(name, ping));
      window.removeEventListener('focus', ping);
      window.removeEventListener('blur', ping);
    };
  }, []);

  // 登录界面阶段也要应用已保存的主题（否则登录窗永远用默认主题，
  // 选过深色主题的用户在登录时会闪一下浅色）
  useEffect(() => {
    void initSettings();
  }, [initSettings]);

  // 锁定态窗口收缩为登录窗尺寸，解锁后恢复主窗口尺寸
  useEffect(() => {
    window.api.window.setLockedMode(!unlocked).catch(() => undefined);
  }, [unlocked]);

  useEffect(() => {
    if (!unlocked) return;
    let offChanges: (() => void) | null = null;
    let offPulled: (() => void) | null = null;
    let offVault: (() => void) | null = null;
    (async () => {
      await initSettings();
      await initSync().catch(() => undefined);
      await initUpdater().catch(() => undefined);
      try {
        await loadAll();
      } catch (e) {
        toast.error('加载失败：' + String(e));
      }
      offChanges = window.api.todos.onChange((payload: unknown) => {
        const p = payload as { type: 'add' | 'change' | 'unlink'; id: string };
        if (!p?.id) return;
        if (p.type === 'unlink') removeOne(p.id);
        else reloadOne(p.id);
      }) as () => void;
      offPulled = window.api.sync.onPulled(() => {
        loadAll().catch((e) => toast.error('同步后刷新失败：' + String(e)));
      }) as () => void;
      // 托盘里切换数据目录后重新加载事项
      offVault = window.api.vault.onSwitched(() => {
        loadAll().catch((e) => toast.error('切换数据目录后刷新失败：' + String(e)));
      }) as () => void;
    })();
    return () => {
      offChanges?.();
      offPulled?.();
      offVault?.();
    };
  }, [unlocked, initSettings, initSync, initUpdater, loadAll, upsertOne, removeOne, reloadOne]);

  useEffect(() => {
    if (!unlocked) return;
    if (error) toast.error(error);
  }, [error, unlocked]);

  // Tray actions can change settings (pause reminders, close-to-tray, autostart).
  // Re-read them whenever the window regains focus so the sidebar stays in sync.
  useEffect(() => {
    if (!unlocked) return;
    const onFocus = () => {
      void initSettings();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [initSettings, unlocked]);

  useEffect(() => {
    const offOpen = window.api.reminders.onOpen((payload) => {
      const id = (payload as { id?: string } | null)?.id;
      if (!id) return;
      // 未登录时不打开编辑器，避免盖在登录页上；先记下来，登录后补开
      if (useAuthStore.getState().phase !== 'ready') {
        pendingOpenIdRef.current = id;
        return;
      }
      openTodo(id);
    });
    const offFired = window.api.reminders.onFired((payload) => {
      const items = payload as FiredReminder[];
      if (!Array.isArray(items) || items.length === 0) return;
      // 未登录时不弹应用内提醒，避免盖在登录页上
      if (useAuthStore.getState().phase !== 'ready') return;
      // The system notification is the primary channel; only add an in-app
      // toast when the user is already looking at the window.
      if (!document.hasFocus()) return;
      showReminderToast(items);
    });
    const offOpenCenter = window.api.reminders.onOpenCenter(() => {
      if (useAuthStore.getState().phase !== 'ready') {
        pendingCenterRef.current = true;
        return;
      }
      useUiStore.getState().setReminderCenterOpen(true);
    });
    const offSyncModal = window.api.sync.onOpenModal(() => {
      if (useAuthStore.getState().phase !== 'ready') {
        pendingSyncRef.current = true;
        return;
      }
      useSyncStore.getState().openModal();
    });
    return () => {
      offOpen();
      offFired();
      offOpenCenter();
      offSyncModal();
    };
  }, []);

  // 解锁后处理锁定期间积压的打开请求。
  useEffect(() => {
    if (!unlocked) return;
    const pendingId = pendingOpenIdRef.current;
    if (pendingId) {
      pendingOpenIdRef.current = null;
      openTodo(pendingId);
    }
    if (pendingCenterRef.current) {
      pendingCenterRef.current = false;
      useUiStore.getState().setReminderCenterOpen(true);
    }
    if (pendingSyncRef.current) {
      pendingSyncRef.current = false;
      useSyncStore.getState().openModal();
    }
  }, [unlocked]);

  if (!unlocked) return <LoginScreen />;

  return <AppLayout />;
}

export default App;
