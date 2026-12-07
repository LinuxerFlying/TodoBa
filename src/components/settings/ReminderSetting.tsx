import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { useSettingsStore } from '../../store/useSettingsStore';

interface AutoLaunchState {
  supported: boolean;
  enabled: boolean;
}

export function ReminderSetting() {
  const enabled = useSettingsStore((s) => s.reminderEnabled);
  const sound = useSettingsStore((s) => s.reminderSound);
  const defaultTime = useSettingsStore((s) => s.reminderDefaultTime);
  const closeToTray = useSettingsStore((s) => s.closeToTray);
  const setEnabled = useSettingsStore((s) => s.setReminderEnabled);
  const setSound = useSettingsStore((s) => s.setReminderSound);
  const setDefaultTime = useSettingsStore((s) => s.setReminderDefaultTime);
  const setCloseToTray = useSettingsStore((s) => s.setCloseToTray);

  const [autoLaunch, setAutoLaunch] = useState<AutoLaunchState>({
    supported: false,
    enabled: false
  });
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    const refresh = () => {
      window.api.app
        .getAutoLaunch()
        .then((r) => setAutoLaunch(r as AutoLaunchState))
        .catch(() => undefined);
    };
    refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, []);

  const toggleAutoLaunch = async () => {
    const result = (await window.api.app.setAutoLaunch(!autoLaunch.enabled)) as AutoLaunchState;
    setAutoLaunch(result);
    if (!result.supported) toast.error('仅安装版支持开机自动启动');
  };

  const sendTest = async () => {
    setTesting(true);
    try {
      const result = (await window.api.reminders.test()) as { ok: boolean };
      if (result.ok) toast.success('测试提醒已发送');
      else toast.error('当前系统不支持桌面通知');
    } catch {
      toast.error('测试提醒发送失败');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="reminder-setting">
      <div className="sidebar-section-title">提醒</div>

      <label className="reminder-check">
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        启用提醒
      </label>
      <label className="reminder-check">
        <input type="checkbox" checked={sound} onChange={(e) => setSound(e.target.checked)} />
        提示音
      </label>
      <label className="reminder-check">
        <input
          type="checkbox"
          checked={closeToTray}
          onChange={(e) => setCloseToTray(e.target.checked)}
        />
        关闭时最小化到托盘
      </label>
      <label
        className="reminder-check"
        title={autoLaunch.supported ? '登录 Windows 后自动在托盘运行' : '仅安装版可用'}
      >
        <input
          type="checkbox"
          checked={autoLaunch.enabled}
          disabled={!autoLaunch.supported}
          onChange={toggleAutoLaunch}
        />
        开机自动启动
      </label>

      <div className="reminder-default-row">
        <span>默认时间</span>
        <input
          type="time"
          value={defaultTime}
          onChange={(e) => setDefaultTime(e.target.value || '09:00')}
        />
      </div>

      <button className="vault-pick-btn" onClick={sendTest} disabled={testing}>
        {testing ? '发送中…' : '发送测试通知'}
      </button>
    </div>
  );
}
