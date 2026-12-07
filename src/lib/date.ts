import { format, parseISO, isBefore, isSameDay, startOfDay, differenceInDays } from 'date-fns';
import { zhCN } from 'date-fns/locale/zh-CN';

export function formatDate(iso?: string): string {
  if (!iso) return '';
  try {
    return format(parseISO(iso), 'yyyy-MM-dd', { locale: zhCN });
  } catch {
    return iso;
  }
}

export function formatDateTime(iso?: string): string {
  if (!iso) return '';
  try {
    return format(parseISO(iso), 'MM-dd HH:mm', { locale: zhCN });
  } catch {
    return iso;
  }
}

export function isOverdue(due?: string, status?: string): boolean {
  if (!due) return false;
  if (status === 'done' || status === 'cancelled' || status === 'archived') return false;
  try {
    return isBefore(parseISO(due), startOfDay(new Date()));
  } catch {
    return false;
  }
}

export function daysUntilDue(due?: string): number | null {
  if (!due) return null;
  try {
    return differenceInDays(parseISO(due), startOfDay(new Date()));
  } catch {
    return null;
  }
}

/** Local wall-clock datetime used by the `remind` field (yyyy-MM-ddTHH:mm). */
export function toLocalDateTime(d: Date): string {
  return format(d, "yyyy-MM-dd'T'HH:mm");
}

export function formatReminder(iso?: string): string {
  if (!iso) return '';
  try {
    const d = parseISO(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return isSameDay(d, new Date())
      ? `今天 ${format(d, 'HH:mm')}`
      : format(d, 'MM-dd HH:mm', { locale: zhCN });
  } catch {
    return iso;
  }
}

export function isReminderDue(remind?: string): boolean {
  if (!remind) return false;
  const ms = Date.parse(remind);
  return !Number.isNaN(ms) && ms <= Date.now();
}

export function todayAt(hour: number, minute = 0): string {
  const d = new Date();
  d.setHours(hour, minute, 0, 0);
  return toLocalDateTime(d);
}

export function tomorrowAt(hour: number, minute = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(hour, minute, 0, 0);
  return toLocalDateTime(d);
}

export function dateAtTime(dateISO: string, hour: number, minute = 0): string {
  const d = parseISO(dateISO);
  if (Number.isNaN(d.getTime())) return todayAt(hour, minute);
  d.setHours(hour, minute, 0, 0);
  return toLocalDateTime(d);
}

export function inMinutes(minutes: number): string {
  return toLocalDateTime(new Date(Date.now() + minutes * 60_000));
}
