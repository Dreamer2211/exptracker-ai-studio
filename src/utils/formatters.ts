import type { FlowTimeRange, ViewerPermissions } from '../types';

export function getTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getCurrentMonthKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const [yearStr, monthStr] = monthKey.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (!Number.isFinite(year) || !Number.isFinite(month)) {
    return getCurrentMonthKey();
  }
  const date = new Date(year, month - 1 + deltaMonths, 1);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function formatMonthLabel(monthKey: string): string {
  const [yearStr, monthStr] = monthKey.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (!Number.isFinite(year) || !Number.isFinite(month)) return monthKey;
  const date = new Date(year, month - 1, 1);
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    year: 'numeric',
  }).format(date);
}

export function formatShortMonthLabel(monthKey: string): string {
  const [yearStr, monthStr] = monthKey.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (!Number.isFinite(year) || !Number.isFinite(month)) return monthKey;
  const date = new Date(year, month - 1, 1);
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    year: '2-digit',
  }).format(date);
}

export function formatDateHeading(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const date = new Date(y, m - 1, d);
  const today = getTodayISO();
  if (dateStr === today) return 'Today';
  const yDate = new Date();
  yDate.setDate(yDate.getDate() - 1);
  const yesterdayISO = `${yDate.getFullYear()}-${String(yDate.getMonth() + 1).padStart(2, '0')}-${String(yDate.getDate()).padStart(2, '0')}`;
  if (dateStr === yesterdayISO) return 'Yesterday';
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

export function formatCurrency(amount: number, _currency: string = 'PKR'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const hasDecimals = Math.abs(safe % 1) > 0.001;
  const formattedNumber = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(safe);
  return `Rs. ${formattedNumber}`;
}

export function formatPKR(amount: number, showSign = false): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const formatted = formatCurrency(Math.abs(safe), 'PKR');
  if (safe < 0) return `-${formatted}`;
  if (showSign && safe > 0) return `+${formatted}`;
  return formatted;
}

export function formatSignedCurrency(
  amount: number,
  type: 'income' | 'expense' | 'transfer',
  currency: string = 'PKR'
): string {
  if (type === 'transfer') {
    return formatCurrency(Math.abs(amount), currency);
  }
  const prefix = type === 'income' ? '+' : '-';
  return `${prefix}${formatCurrency(Math.abs(amount), currency)}`;
}

export function parseISODateParts(
  dateStr: string
): { year: number; month: number; day: number } | null {
  const match = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec((dateStr || '').trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

export function formatISODateParts(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function getDaysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function getMonthEndISO(monthKey: string): string {
  const [yStr, mStr] = monthKey.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
    return getTodayISO();
  }
  const lastDay = getDaysInMonth(year, month);
  return formatISODateParts(year, month, lastDay);
}

export function addDaysISO(dateStr: string, deltaDays: number): string {
  const parts = parseISODateParts(dateStr);
  if (!parts) return dateStr;
  const dt = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + deltaDays));
  return formatISODateParts(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function addMonthsClampedISO(anchorDateStr: string, deltaMonths: number): string {
  const parts = parseISODateParts(anchorDateStr);
  if (!parts) return anchorDateStr;
  const totalMonths = parts.year * 12 + (parts.month - 1) + deltaMonths;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1;
  const maxDay = getDaysInMonth(targetYear, targetMonth);
  const clampedDay = Math.min(parts.day, maxDay);
  return formatISODateParts(targetYear, targetMonth, clampedDay);
}

export const FLOW_TIME_RANGE_OPTIONS: Array<{
  id: FlowTimeRange;
  label: string;
  shortLabel: string;
}> = [
  { id: 'this_week', label: 'This Week', shortLabel: 'Week' },
  { id: 'this_month', label: 'This Month', shortLabel: 'Month' },
  { id: '3_months', label: '3 Months', shortLabel: '3M' },
  { id: '6_months', label: '6 Months', shortLabel: '6M' },
  { id: '1_year', label: '1 Year', shortLabel: '1Y' },
  { id: 'all_time', label: 'All Time', shortLabel: 'All' },
];

export function getFlowTimeRangeBounds(
  range: FlowTimeRange,
  referenceDate?: Date
): { startISO: string | null; endISO: string | null } {
  if (range === 'all_time') {
    return { startISO: null, endISO: null };
  }
  const ref = referenceDate || new Date();
  const todayISO = formatISODateParts(ref.getFullYear(), ref.getMonth() + 1, ref.getDate());

  if (range === 'this_week') {
    const dayOfWeek = ref.getDay(); // 0 = Sun, 1 = Mon, ...
    const diffToMon = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
    const startISO = addDaysISO(todayISO, -diffToMon);
    const endISO = addDaysISO(startISO, 6);
    return { startISO, endISO };
  }

  if (range === 'this_month') {
    const monthKey = todayISO.slice(0, 7);
    return { startISO: `${monthKey}-01`, endISO: getMonthEndISO(monthKey) };
  }

  if (range === '3_months') {
    return { startISO: addMonthsClampedISO(todayISO, -3), endISO: todayISO };
  }

  if (range === '6_months') {
    return { startISO: addMonthsClampedISO(todayISO, -6), endISO: todayISO };
  }

  return { startISO: addMonthsClampedISO(todayISO, -12), endISO: todayISO };
}

export function isDateInFlowTimeRange(
  dateStr: string,
  range: FlowTimeRange,
  referenceDate?: Date
): boolean {
  if (range === 'all_time') return true;
  if (!dateStr) return false;
  const d = dateStr.trim().slice(0, 10);
  if (!d) return false;
  const { startISO, endISO } = getFlowTimeRangeBounds(range, referenceDate);
  if (startISO && d < startISO) return false;
  if (endISO && d > endISO) return false;
  return true;
}

export function isMonthAllowedForViewer(
  monthKey: string,
  permissions?: ViewerPermissions | null
): boolean {
  if (!permissions || permissions.monthScope === 'all') return true;
  const cleanMonth = (monthKey || '').trim().slice(0, 7);
  if (!/^[0-9]{4}-[0-9]{2}$/.test(cleanMonth)) return false;

  const currentMonth = getCurrentMonthKey();
  if (permissions.monthScope === 'current_month') {
    return cleanMonth === currentMonth;
  }
  if (permissions.monthScope === 'last_3_months') {
    const m1 = shiftMonthKey(currentMonth, -1);
    const m2 = shiftMonthKey(currentMonth, -2);
    return cleanMonth === currentMonth || cleanMonth === m1 || cleanMonth === m2;
  }
  if (permissions.monthScope === 'specific_months') {
    if (!Array.isArray(permissions.allowedMonths) || permissions.allowedMonths.length === 0) {
      return false;
    }
    return permissions.allowedMonths.includes(cleanMonth);
  }
  return true;
}

