import {
  addMonths,
  endOfMonth,
  format,
  getDaysInMonth,
  isToday,
  isYesterday,
  parse,
  startOfDay,
  startOfMonth,
} from 'date-fns';
import { vi } from 'date-fns/locale';

export function getCurrentMonthKey(date = new Date()): string {
  return format(date, 'yyyy-MM');
}

export function parseMonthKey(monthKey: string): Date {
  return parse(`${monthKey}-01`, 'yyyy-MM-dd', new Date());
}

export function getMonthDateRange(monthKey: string): {
  startMs: number;
  endMs: number;
  daysInMonth: number;
} {
  const base = parseMonthKey(monthKey);
  return {
    startMs: startOfMonth(base).getTime(),
    endMs: endOfMonth(base).getTime(),
    daysInMonth: getDaysInMonth(base),
  };
}

export function shiftMonthKey(monthKey: string, delta: number): string {
  const base = parseMonthKey(monthKey);
  return format(addMonths(base, delta), 'yyyy-MM');
}

export function formatMonthTitle(monthKey: string): string {
  const base = parseMonthKey(monthKey);
  return `Tháng ${format(base, 'MM/yyyy')}`;
}

/**
 * Nhãn ngày chuẩn tiếng Việt cho danh sách giao dịch:
 * "Hôm nay", "Hôm qua", hoặc "Thứ Sáu, 05/12"
 */
export function formatTransactionGroupHeader(timestamp: number): string {
  const d = new Date(timestamp);
  if (isToday(d)) return 'Hôm nay';
  if (isYesterday(d)) return 'Hôm qua';

  const raw = format(d, 'EEEE, dd/MM', { locale: vi });
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

export function formatTimeShort(timestamp: number): string {
  return format(new Date(timestamp), 'HH:mm');
}

export function getDayStartKey(timestamp: number): number {
  return startOfDay(new Date(timestamp)).getTime();
}
