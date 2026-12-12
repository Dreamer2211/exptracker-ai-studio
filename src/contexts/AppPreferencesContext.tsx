import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import {
  DEFAULT_QUICK_LOG_TEMPLATES,
  type AppThemeMode,
  type FlowTimeRange,
  type QuickLogTemplate,
} from '../types';
import { formatPKR } from '../utils/formatters';

const THEME_STORAGE_KEY = 'exptracker_theme';
const MASK_BALANCES_KEY = 'exptracker_mask_balances';
const QUICK_TEMPLATES_KEY = 'exptracker_quick_log_templates_v1';
const TOUR_COMPLETED_KEY = 'exptracker_tour_completed';
const FLOW_TIME_RANGE_KEY = 'exptracker_flow_time_range_v1';

interface AppPreferencesContextValue {
  theme: AppThemeMode;
  setTheme: (next: AppThemeMode) => void;
  toggleTheme: () => void;
  maskBalances: boolean;
  setMaskBalances: (next: boolean) => void;
  toggleMaskBalances: () => void;
  formatMoney: (amount: number, showSign?: boolean) => string;
  quickLogTemplates: QuickLogTemplate[];
  saveQuickLogTemplates: (next: QuickLogTemplate[]) => void;
  resetQuickLogTemplates: () => void;
  tourCompleted: boolean;
  markTourCompleted: (completed?: boolean) => void;
  flowTimeRange: FlowTimeRange;
  setFlowTimeRange: (next: FlowTimeRange) => void;
}

const AppPreferencesContext = createContext<AppPreferencesContextValue | null>(null);

function readInitialTheme(): AppThemeMode {
  if (typeof localStorage === 'undefined') return 'light';
  const stored = localStorage.getItem(THEME_STORAGE_KEY);
  return stored === 'dark' ? 'dark' : 'light';
}

function readInitialMask(): boolean {
  if (typeof localStorage === 'undefined') return false;
  return localStorage.getItem(MASK_BALANCES_KEY) === 'true';
}

function readInitialTemplates(): QuickLogTemplate[] {
  if (typeof localStorage === 'undefined') return DEFAULT_QUICK_LOG_TEMPLATES;
  try {
    const raw = localStorage.getItem(QUICK_TEMPLATES_KEY);
    if (!raw) return DEFAULT_QUICK_LOG_TEMPLATES;
    const parsed = JSON.parse(raw) as QuickLogTemplate[];
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_QUICK_LOG_TEMPLATES;
    return parsed.slice(0, 12);
  } catch {
    return DEFAULT_QUICK_LOG_TEMPLATES;
  }
}

export async function syncNativeStatusBarTheme(theme: AppThemeMode): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await StatusBar.setOverlaysWebView({ overlay: true });
    // Style.Dark renders light system icons on dark backgrounds; Style.Light renders dark icons on light backgrounds
    await StatusBar.setStyle({
      style: theme === 'dark' ? Style.Dark : Style.Light,
    });
  } catch {
    // Ignore on platforms where status bar calls are unsupported
  }
}

function readInitialFlowTimeRange(): FlowTimeRange {
  if (typeof localStorage === 'undefined') return 'all_time';
  const stored = localStorage.getItem(FLOW_TIME_RANGE_KEY);
  if (
    stored === 'this_week' ||
    stored === 'this_month' ||
    stored === '3_months' ||
    stored === '6_months' ||
    stored === '1_year' ||
    stored === 'all_time'
  ) {
    return stored;
  }
  return 'all_time';
}

export function AppPreferencesProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<AppThemeMode>(readInitialTheme);
  const [maskBalances, setMaskBalancesState] = useState<boolean>(readInitialMask);
  const [quickLogTemplates, setQuickLogTemplates] = useState<QuickLogTemplate[]>(readInitialTemplates);
  const [tourCompleted, setTourCompleted] = useState<boolean>(() => {
    if (typeof localStorage === 'undefined') return false;
    return localStorage.getItem(TOUR_COMPLETED_KEY) === 'true';
  });
  const [flowTimeRange, setFlowTimeRangeState] = useState<FlowTimeRange>(readInitialFlowTimeRange);

  useEffect(() => {
    const isDark = theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    document.documentElement.classList.toggle('native-android', Capacitor.isNativePlatform());
    document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    }
    void syncNativeStatusBarTheme(theme);
  }, [theme]);

  const setTheme = useCallback((next: AppThemeMode) => {
    setThemeState(next);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const setMaskBalances = useCallback((next: boolean) => {
    setMaskBalancesState(next);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(MASK_BALANCES_KEY, next ? 'true' : 'false');
    }
  }, []);

  const toggleMaskBalances = useCallback(() => {
    setMaskBalancesState((prev) => {
      const next = !prev;
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(MASK_BALANCES_KEY, next ? 'true' : 'false');
      }
      return next;
    });
  }, []);

  const formatMoney = useCallback(
    (amount: number, showSign = false) => {
      if (maskBalances) return 'Rs. •••••';
      return formatPKR(amount, showSign);
    },
    [maskBalances]
  );

  const saveQuickLogTemplates = useCallback((next: QuickLogTemplate[]) => {
    const cleaned = next.slice(0, 12);
    setQuickLogTemplates(cleaned);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(QUICK_TEMPLATES_KEY, JSON.stringify(cleaned));
    }
  }, []);

  const resetQuickLogTemplates = useCallback(() => {
    setQuickLogTemplates(DEFAULT_QUICK_LOG_TEMPLATES);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(QUICK_TEMPLATES_KEY, JSON.stringify(DEFAULT_QUICK_LOG_TEMPLATES));
    }
  }, []);

  const markTourCompleted = useCallback((completed = true) => {
    setTourCompleted(completed);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(TOUR_COMPLETED_KEY, completed ? 'true' : 'false');
    }
  }, []);

  const setFlowTimeRange = useCallback((next: FlowTimeRange) => {
    setFlowTimeRangeState(next);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(FLOW_TIME_RANGE_KEY, next);
    }
  }, []);

  return (
    <AppPreferencesContext.Provider
      value={{
        theme,
        setTheme,
        toggleTheme,
        maskBalances,
        setMaskBalances,
        toggleMaskBalances,
        formatMoney,
        quickLogTemplates,
        saveQuickLogTemplates,
        resetQuickLogTemplates,
        tourCompleted,
        markTourCompleted,
        flowTimeRange,
        setFlowTimeRange,
      }}
    >
      {children}
    </AppPreferencesContext.Provider>
  );
}

export function useAppPreferences(): AppPreferencesContextValue {
  const ctx = useContext(AppPreferencesContext);
  if (!ctx) {
    throw new Error('useAppPreferences must be used within AppPreferencesProvider');
  }
  return ctx;
}
