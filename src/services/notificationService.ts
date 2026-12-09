import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { RecurringRule, UniversityFeeEntry } from '../types';
import { addDaysISO, getTodayISO } from '../utils/formatters';
import { generateOccurrenceDatesForRule } from './ledgerService';

const DUE_ALERTS_ENABLED_KEY = 'exptracker_due_alerts_enabled_v1';

export interface UpcomingDueItem {
  id: string;
  source: 'universityFee' | 'recurring';
  title: string;
  subtitle: string;
  dueDate: string;
  amount: number;
  isOverdue: boolean;
  daysUntil: number;
  feeEntry?: UniversityFeeEntry;
  recurringRule?: RecurringRule;
}

export function isDueAlertsEnabled(): boolean {
  if (typeof localStorage === 'undefined') return true;
  const raw = localStorage.getItem(DUE_ALERTS_ENABLED_KEY);
  return raw !== 'false';
}

export function setDueAlertsEnabled(enabled: boolean): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(DUE_ALERTS_ENABLED_KEY, enabled ? 'true' : 'false');
}

function diffDaysISO(fromISO: string, toISO: string): number {
  const [y1, m1, d1] = fromISO.split('-').map(Number);
  const [y2, m2, d2] = toISO.split('-').map(Number);
  const a = Date.UTC(y1, (m1 || 1) - 1, d1 || 1);
  const b = Date.UTC(y2, (m2 || 1) - 1, d2 || 1);
  return Math.round((b - a) / (24 * 60 * 60 * 1000));
}

export function computeUpcomingDues(
  fees: UniversityFeeEntry[],
  rules: RecurringRule[],
  windowDays = 3
): UpcomingDueItem[] {
  const today = getTodayISO();
  const horizon = addDaysISO(today, windowDays);
  const dues: UpcomingDueItem[] = [];

  for (const fee of fees) {
    if (fee.status === 'paid') continue;
    const targetDate = (fee.dueDate || fee.date || '').trim();
    if (!targetDate) continue;
    if (targetDate <= horizon) {
      const remaining = Math.max(0, fee.amount - (Number(fee.paidAmount) || 0));
      const daysUntil = diffDaysISO(today, targetDate);
      dues.push({
        id: `ufee_${fee.id}`,
        source: 'universityFee',
        title: `${fee.semester} · ${fee.feeHead}`,
        subtitle: `${fee.challanCode} · ${fee.status === 'partial' ? 'Partial Challan' : 'Pending Challan'}`,
        dueDate: targetDate,
        amount: remaining > 0 ? remaining : fee.amount,
        isOverdue: daysUntil < 0,
        daysUntil,
        feeEntry: fee,
      });
    }
  }

  for (const rule of rules) {
    if (!rule.active) continue;
    const skipped = new Set(rule.skippedDates || []);
    const dates = generateOccurrenceDatesForRule(rule, horizon, 120);
    const nextDue = dates.find((d) => d >= today && d <= horizon && !skipped.has(d));
    if (nextDue) {
      const daysUntil = diffDaysISO(today, nextDue);
      dues.push({
        id: `rec_${rule.id}_${nextDue}`,
        source: 'recurring',
        title: rule.title,
        subtitle: `${rule.category} · ${rule.type === 'income' ? 'Expected Income' : 'Recurring Bill'}`,
        dueDate: nextDue,
        amount: rule.amount,
        isOverdue: false,
        daysUntil,
        recurringRule: rule,
      });
    }
  }

  return dues.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

export async function syncLocalDueNotifications(dues: UpcomingDueItem[]): Promise<void> {
  if (!Capacitor.isNativePlatform() || !isDueAlertsEnabled()) return;
  try {
    const perm = await LocalNotifications.checkPermissions();
    if (perm.display === 'prompt') {
      const req = await LocalNotifications.requestPermissions();
      if (req.display !== 'granted') return;
    } else if (perm.display !== 'granted') {
      return;
    }

    const pending = await LocalNotifications.getPending();
    const existingIds = (pending.notifications || [])
      .filter((n) => n.id >= 7000 && n.id < 7200)
      .map((n) => ({ id: n.id }));
    if (existingIds.length > 0) {
      await LocalNotifications.cancel({ notifications: existingIds });
    }

    const futureDues = dues.filter((d) => d.daysUntil >= 0 && d.daysUntil <= 3).slice(0, 10);
    if (futureDues.length === 0) return;

    const notifications = futureDues.map((due, index) => {
      const [y, m, d] = due.dueDate.split('-').map(Number);
      const targetAt = new Date(y, (m || 1) - 1, d || 1, 9, 0, 0);
      if (targetAt.getTime() <= Date.now() + 5000) {
        targetAt.setTime(Date.now() + (index + 1) * 60000);
      }
      return {
        id: 7000 + index,
        title:
          due.source === 'universityFee'
            ? `University Fee Due: ${due.title}`
            : `Upcoming Schedule: ${due.title}`,
        body: `Rs. ${due.amount.toLocaleString('en-PK')} scheduled for ${due.dueDate}.`,
        schedule: { at: targetAt },
      };
    });

    await LocalNotifications.schedule({ notifications });
  } catch {
    // Graceful no-op on restricted Android OEMs or Web
  }
}
