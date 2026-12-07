import { useEffect } from 'react';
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

  useHotkeys();

  useEffect(() => {
    void initAuth();
  }, [initAuth]);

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
    })();
    return () => {
      offChanges?.();
      offPulled?.();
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
      // 未登录时不打开编辑器，避免盖在登录页上
      if (useAuthStore.getState().phase !== 'ready') return;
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
      if (useAuthStore.getState().phase !== 'ready') return;
      useUiStore.getState().setReminderCenterOpen(true);
    });
    return () => {
      offOpen();
      offFired();
      offOpenCenter();
    };
  }, []);

  if (!unlocked) return <LoginScreen />;

  return <AppLayout />;
}

export default App;
