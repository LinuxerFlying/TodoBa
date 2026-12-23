import { getSettings } from '../ipc/settings';
import { sendToRenderer, showMainWindow } from './window-manager';

/**
 * 单机启动锁的会话状态。
 *
 * 渲染端在 locked/unlocked 切换时会调用 `window:setLockedMode`，这里据此维护
 * 「当前是否已解锁」和「最后一次键鼠活动时间」。定时器按 `autoLockMinutes`
 * 判断是否长时间无操作，达到阈值就通知渲染端回到登录页。
 *
 * 手动锁定来自托盘右键菜单，锁定后窗口保持/切回登录页。
 */

const CHECK_MS = 15_000;

let unlocked = false;
let lastActivityAt = Date.now();
let timer: NodeJS.Timeout | null = null;

export function isSessionUnlocked(): boolean {
  return unlocked;
}

/** 由渲染端 `window:setLockedMode` 调用：true 表示刚解锁，false 表示已锁定。 */
export function setSessionUnlocked(value: boolean) {
  if (value === unlocked) return;
  unlocked = value;
  lastActivityAt = Date.now();
}

/** 渲染端上报的键鼠活动（已节流），用于刷新空闲计时。 */
export function noteActivity() {
  lastActivityAt = Date.now();
}

export function requestLock(reason: 'manual' | 'idle'): boolean {
  if (!unlocked) return false;
  // 先标记为已锁定，避免定时器在渲染端响应前重复触发。
  unlocked = false;
  // 手动锁定时把窗口带到前台，用户能立刻看到登录页；自动锁定不打扰。
  if (reason === 'manual') showMainWindow();
  sendToRenderer('app:lock', { reason });
  return true;
}

export function startLockWatcher() {
  if (timer) return;
  timer = setInterval(() => {
    if (!unlocked) return;
    const minutes = getSettings().autoLockMinutes;
    if (!Number.isFinite(minutes) || minutes <= 0) return;
    if (Date.now() - lastActivityAt >= minutes * 60_000) {
      requestLock('idle');
    }
  }, CHECK_MS);
}

export function stopLockWatcher() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
