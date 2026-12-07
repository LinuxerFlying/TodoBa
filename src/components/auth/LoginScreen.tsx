import { useEffect, useRef, useState } from 'react';
import { TitleBar } from '../layout/TitleBar';
import { Button } from '../ui/Button';
import { useAuthStore } from '../../store/useAuthStore';

function formatLastLogin(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(
    d.getMinutes()
  )}`;
}

export function LoginScreen() {
  const phase = useAuthStore((s) => s.phase);
  const username = useAuthStore((s) => s.username);
  const lastLoginAt = useAuthStore((s) => s.lastLoginAt);
  const error = useAuthStore((s) => s.error);
  const busy = useAuthStore((s) => s.busy);
  const login = useAuthStore((s) => s.login);
  const setup = useAuthStore((s) => s.setup);
  const reset = useAuthStore((s) => s.reset);

  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const passRef = useRef<HTMLInputElement>(null);

  const isSetup = phase === 'setup';
  const checking = phase === 'checking';

  useEffect(() => {
    // 登录态只需输密码，直接聚焦；设置账号时先填用户名
    if (phase === 'login') passRef.current?.focus();
  }, [phase]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (busy || checking) return;

    if (isSetup) {
      const trimmed = name.trim();
      if (!trimmed) return setLocalError('请输入用户名');
      if (password.length < 4) return setLocalError('密码至少 4 位');
      if (password !== confirmPassword) return setLocalError('两次输入的密码不一致');
      await setup(trimmed, password);
      return;
    }

    if (!password) return setLocalError('请输入密码');
    await login(password);
  };

  const handleReset = async () => {
    const ok = window.confirm(
      '重置账号会清空本机保存的用户名和密码，之后需要重新设置。事项数据不会受影响。确定重置吗？'
    );
    if (!ok) return;
    setPassword('');
    setConfirmPassword('');
    setName('');
    await reset();
  };

  const shownError = localError || error;

  return (
    <div className="app-shell">
      <TitleBar showEditorToggle={false} />
      <div className="login-screen">
        <form className="login-card" onSubmit={submit}>
          <div className="login-brand">
            <span className="login-logo">✓</span>
            <div className="login-brand-text">
              <div className="login-title">TodoBa</div>
              <div className="login-subtitle">
                {checking ? '正在读取本地账号…' : isSetup ? '设置本地账号' : '欢迎回来'}
              </div>
            </div>
          </div>

          {!checking && (
            <>
              {isSetup ? (
                <label className="login-field">
                  <span className="login-label">用户名</span>
                  <input
                    className="ui-input"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="例如：flying"
                    maxLength={32}
                    autoFocus
                    autoComplete="username"
                  />
                </label>
              ) : (
                <div className="login-account">
                  <span className="login-account-name">{username}</span>
                  {lastLoginAt && (
                    <span className="login-account-time">
                      上次登录 {formatLastLogin(lastLoginAt)}
                    </span>
                  )}
                </div>
              )}

              <label className="login-field">
                <span className="login-label">密码</span>
                <input
                  ref={passRef}
                  className="ui-input"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={isSetup ? '至少 4 位' : '请输入密码'}
                  autoComplete={isSetup ? 'new-password' : 'current-password'}
                />
              </label>

              {isSetup && (
                <label className="login-field">
                  <span className="login-label">确认密码</span>
                  <input
                    className="ui-input"
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="再输入一次"
                    autoComplete="new-password"
                  />
                </label>
              )}

              {shownError && <div className="login-error">{shownError}</div>}

              <Button type="submit" variant="primary" className="login-submit" disabled={busy}>
                {busy ? '请稍候…' : isSetup ? '创建账号' : '登录'}
              </Button>

              {isSetup ? (
                <p className="login-hint">
                  账号只保存在本机，密码以加盐哈希存储，不会上传到任何服务器。
                </p>
              ) : (
                <button type="button" className="login-link" onClick={handleReset}>
                  忘记密码？重置账号
                </button>
              )}
            </>
          )}
        </form>
      </div>
    </div>
  );
}
