import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { LedgerEntry, MonthlyConfig } from '../types';

const BUDGET_ALERTS_ENABLED_KEY = 'exptracker_budget_alerts_enabled_v1';
const BUDGET_NOTIFIED_MAP_KEY = 'exptracker_budget_alerts_notified_v1';

export type BudgetAlertSeverity = 'warning' | 'exceeded';

export interface CategoryBudgetAlert {
  category: string;
  monthKey: string;
  budget: number;
  spent: number;
  percentUsed: number;
  threshold: 80 | 100;
  severity: BudgetAlertSeverity;
  remaining: number;
  overBy: number;
  txCount: number;
}

export interface EntryBudgetImpact {
  category: string;
  monthKey: string;
  budget: number;
  previousSpent: number;
  projectedSpent: number;
  previousPct: number;
  projectedPct: number;
  severity: 'ok' | 'warning' | 'exceeded';
  crossedThreshold: 80 | 100 | null;
  remaining: number;
  overBy: number;
}

export function isBudgetAlertsEnabled(): boolean {
  if (typeof localStorage === 'undefined') return true;
  return localStorage.getItem(BUDGET_ALERTS_ENABLED_KEY) !== 'false';
}

export function setBudgetAlertsEnabled(enabled: boolean): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(BUDGET_ALERTS_ENABLED_KEY, enabled ? 'true' : 'false');
}

function readNotifiedMap(): Record<string, number> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(BUDGET_NOTIFIED_MAP_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, number>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeNotifiedMap(map: Record<string, number>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    // Keep only recent 80 alert markers
    const entries = Object.entries(map)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 80);
    localStorage.setItem(BUDGET_NOTIFIED_MAP_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore storage quota issues
  }
}

function makeAlertNotificationKey(monthKey: string, category: string, threshold: 80 | 100): string {
  return `${monthKey}::${category.trim().toLowerCase()}::${threshold}`;
}

export function hasNotifiedBudgetThreshold(
  monthKey: string,
  category: string,
  threshold: 80 | 100
): boolean {
  const map = readNotifiedMap();
  return Boolean(map[makeAlertNotificationKey(monthKey, category, threshold)]);
}

export function markNotifiedBudgetThreshold(
  monthKey: string,
  category: string,
  threshold: 80 | 100
): void {
  const map = readNotifiedMap();
  map[makeAlertNotificationKey(monthKey, category, threshold)] = Date.now();
  writeNotifiedMap(map);
}

export function computeCategoryBudgetAlerts(
  entries: LedgerEntry[],
  monthlyConfig: MonthlyConfig | null | undefined,
  monthKey: string
): CategoryBudgetAlert[] {
  const budgets = monthlyConfig?.categoryBudgets || {};
  const spendMap = new Map<string, { spent: number; txCount: number }>();

  for (const e of entries) {
    if (e.type !== 'expense' || e.category.trim().toLowerCase() === 'transfer') continue;
    if (e.monthKey !== monthKey) continue;
    const prev = spendMap.get(e.category) || { spent: 0, txCount: 0 };
    prev.spent += Number(e.amount) || 0;
    prev.txCount += 1;
    spendMap.set(e.category, prev);
  }

  const alerts: CategoryBudgetAlert[] = [];
  for (const [category, rawBudget] of Object.entries(budgets)) {
    const budget = Number(rawBudget) || 0;
    if (budget <= 0) continue;

    const info = spendMap.get(category) || { spent: 0, txCount: 0 };
    const spent = Math.round(info.spent * 100) / 100;
    const percentUsed = (spent / budget) * 100;

    if (percentUsed < 80) continue;

    const threshold: 80 | 100 = percentUsed >= 100 ? 100 : 80;
    const severity: BudgetAlertSeverity = percentUsed >= 100 ? 'exceeded' : 'warning';

    alerts.push({
      category,
      monthKey,
      budget,
      spent,
      percentUsed,
      threshold,
      severity,
      remaining: Math.max(0, Math.round((budget - spent) * 100) / 100),
      overBy: Math.max(0, Math.round((spent - budget) * 100) / 100),
      txCount: info.txCount,
    });
  }

  return alerts.sort((a, b) => {
    if (a.severity !== b.severity) {
      return a.severity === 'exceeded' ? -1 : 1;
    }
    if (Math.abs(b.percentUsed - a.percentUsed) > 0.01) {
      return b.percentUsed - a.percentUsed;
    }
    return b.spent - a.spent;
  });
}

export function evaluateEntryBudgetImpact(params: {
  entries: LedgerEntry[];
  monthlyConfig: MonthlyConfig | null | undefined;
  monthKey: string;
  category: string;
  newAmount: number;
  excludeEntryId?: string;
}): EntryBudgetImpact | null {
  const { entries, monthlyConfig, monthKey, category, newAmount, excludeEntryId } = params;
  const cleanCat = category.trim();
  if (!cleanCat || !monthKey || !Number.isFinite(newAmount) || newAmount <= 0) {
    return null;
  }

  const budgets = monthlyConfig?.categoryBudgets || {};
  const budget = Number(budgets[cleanCat]) || 0;
  if (budget <= 0) return null;

  let previousSpent = 0;
  for (const e of entries) {
    if (e.type !== 'expense' || e.category.trim().toLowerCase() === 'transfer') continue;
    if (e.monthKey !== monthKey) continue;
    if (excludeEntryId && e.id === excludeEntryId) continue;
    if (e.category.trim().toLowerCase() !== cleanCat.toLowerCase()) continue;
    previousSpent += Number(e.amount) || 0;
  }

  previousSpent = Math.round(previousSpent * 100) / 100;
  const projectedSpent = Math.round((previousSpent + newAmount) * 100) / 100;
  const previousPct = (previousSpent / budget) * 100;
  const projectedPct = (projectedSpent / budget) * 100;

  let severity: 'ok' | 'warning' | 'exceeded' = 'ok';
  if (projectedPct >= 100) severity = 'exceeded';
  else if (projectedPct >= 80) severity = 'warning';

  let crossedThreshold: 80 | 100 | null = null;
  if (projectedPct >= 100 && previousPct < 100) {
    crossedThreshold = 100;
  } else if (projectedPct >= 80 && previousPct < 80) {
    crossedThreshold = 80;
  }

  return {
    category: cleanCat,
    monthKey,
    budget,
    previousSpent,
    projectedSpent,
    previousPct,
    projectedPct,
    severity,
    crossedThreshold,
    remaining: Math.max(0, Math.round((budget - projectedSpent) * 100) / 100),
    overBy: Math.max(0, Math.round((projectedSpent - budget) * 100) / 100),
  };
}

function stableNotificationId(key: string): number {
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) % 190;
  }
  return 7200 + Math.abs(hash);
}

export async function triggerCategoryBudgetNotificationIfNeeded(
  alert: CategoryBudgetAlert
): Promise<boolean> {
  if (!isBudgetAlertsEnabled()) return false;
  if (hasNotifiedBudgetThreshold(alert.monthKey, alert.category, alert.threshold)) {
    return false;
  }
  markNotifiedBudgetThreshold(alert.monthKey, alert.category, alert.threshold);

  if (!Capacitor.isNativePlatform()) {
    return true;
  }

  try {
    const perm = await LocalNotifications.checkPermissions();
    if (perm.display === 'prompt') {
      const req = await LocalNotifications.requestPermissions();
      if (req.display !== 'granted') return true;
    } else if (perm.display !== 'granted') {
      return true;
    }

    const title =
      alert.threshold === 100
        ? `Budget Limit Exceeded: ${alert.category}`
        : `80% Budget Alert: ${alert.category}`;
    const body =
      alert.overBy > 0
        ? `Spent Rs. ${alert.spent.toLocaleString('en-PK')} (${alert.percentUsed.toFixed(0)}%) — over your Rs. ${alert.budget.toLocaleString('en-PK')} monthly limit by Rs. ${alert.overBy.toLocaleString('en-PK')}.`
        : `Spent Rs. ${alert.spent.toLocaleString('en-PK')} (${alert.percentUsed.toFixed(0)}%) of your Rs. ${alert.budget.toLocaleString('en-PK')} monthly budget.`;

    await LocalNotifications.schedule({
      notifications: [
        {
          id: stableNotificationId(
            makeAlertNotificationKey(alert.monthKey, alert.category, alert.threshold)
          ),
          title,
          body,
          schedule: { at: new Date(Date.now() + 1200) },
        },
      ],
    });
  } catch {
    // Graceful no-op if native local notifications are restricted
  }

  return true;
}
