import { useCallback, useEffect, useMemo, useState } from 'react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { useUiStore } from '../../store/useUiStore';
import { formatReminder, inMinutes } from '../../lib/date';
import { openTodo } from '../../lib/open-todo';
import { cx } from '../../lib/classnames';

export type ReminderState = 'due' | 'snoozed' | 'today' | 'upcoming';

interface ReminderView {
  id: string;
  title: string;
  remindAt: string;
  nextAt: string;
  state: ReminderState;
}

const GROUPS: { key: ReminderState; label: string }[] = [
  { key: 'due', label: '待处理' },
  { key: 'snoozed', label: '稍后提醒' },
  { key: 'today', label: '今天' },
  { key: 'upcoming', label: '即将到来' }
];

export function ReminderCenter() {
  const open = useUiStore((s) => s.reminderCenterOpen);
  const setOpen = useUiStore((s) => s.setReminderCenterOpen);
  const [views, setViews] = useState<ReminderView[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    try {
      const list = (await window.api.reminders.list()) as ReminderView[];
      setViews(Array.isArray(list) ? list : []);
    } catch {
      setViews([]);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    void load().finally(() => setLoading(false));
    // Another reminder can fire while the dialog is open; keep it live.
    const off = window.api.reminders.onFired(() => void load());
    return () => {
      off();
    };
  }, [open, load]);

  const grouped = useMemo(
    () =>
      GROUPS.map((group) => ({
        ...group,
        items: views.filter((v) => v.state === group.key)
      })).filter((group) => group.items.length > 0),
    [views]
  );

  const act = async (action: Promise<unknown>) => {
    try {
      await action;
    } catch {
      /* the list refresh below shows the real state */
    }
    await load();
  };

  const openItem = (id: string) => {
    openTodo(id);
    setOpen(false);
  };

  return (
    <Modal
      open={open}
      title="提醒中心"
      width={560}
      onClose={() => setOpen(false)}
      footer={
        <Button variant="ghost" onClick={() => setOpen(false)}>
          关闭
        </Button>
      }
    >
      {views.length === 0 ? (
        <div className="reminder-center-empty">
          {loading ? '加载中…' : '暂无提醒。在事项里设置提醒时间后会显示在这里。'}
        </div>
      ) : (
        <div className="reminder-center">
          {grouped.map((group) => (
            <div key={group.key} className="reminder-center-group">
              <div className="reminder-center-group-title">
                {group.label}（{group.items.length}）
              </div>
              {group.items.map((view) => (
                <div
                  key={view.id}
                  className={cx('reminder-center-item', `state-${view.state}`)}
                >
                  <button
                    type="button"
                    className="reminder-center-main"
                    onClick={() => openItem(view.id)}
                    title={`打开「${view.title}」`}
                  >
                    <span className="reminder-center-title">{view.title}</span>
                    <span className="reminder-center-time">
                      {formatReminder(view.nextAt)}
                    </span>
                  </button>
                  <div className="reminder-center-actions">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void act(window.api.reminders.snooze(view.id, inMinutes(10)))}
                    >
                      稍后 10 分钟
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void act(window.api.reminders.complete(view.id))}
                    >
                      完成
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void act(window.api.reminders.clear(view.id))}
                    >
                      清除
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
