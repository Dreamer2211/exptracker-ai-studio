import type { AccountType } from '../types';

export type AccountBrandId =
  | 'easypaisa'
  | 'jazzcash'
  | 'upaisa'
  | 'sadapay'
  | 'nayapay'
  | 'raqami'
  | 'hbl'
  | 'cash'
  | 'default';

export interface AccountBrandTheme {
  id: AccountBrandId;
  /** Short human-readable platform badge label shown next to account type, or null for generic fallback */
  platformLabel: string | null;
  primaryColor: string;
  secondaryColor: string;
  /** Top 4px accent bar background (supports CSS solid color or linear-gradient) */
  topBarBackground: string;
  /** Header wash background for Light mode */
  headerTintLight: string;
  /** Header wash background for Dark mode */
  headerTintDark: string;
  /** Subtle card border color for Light mode */
  borderLight: string;
  /** Subtle card border color for Dark mode */
  borderDark: string;
  /** Pill tag styling for Light mode */
  pillBgLight: string;
  pillTextLight: string;
  pillBorderLight: string;
  /** Pill tag styling for Dark mode */
  pillBgDark: string;
  pillTextDark: string;
  pillBorderDark: string;
  /** Accent text color for subtle card links / highlights */
  accentTextClass: string;
}

const BRAND_THEMES: Record<AccountBrandId, AccountBrandTheme> = {
  easypaisa: {
    id: 'easypaisa',
    platformLabel: 'EasyPaisa',
    primaryColor: '#00A859',
    secondaryColor: '#00A859',
    topBarBackground: '#00A859',
    headerTintLight: '#E8F8F0',
    headerTintDark: 'rgba(0, 168, 89, 0.14)',
    borderLight: 'rgba(0, 168, 89, 0.28)',
    borderDark: 'rgba(0, 168, 89, 0.34)',
    pillBgLight: '#D8F3E5',
    pillTextLight: '#006B38',
    pillBorderLight: 'rgba(0, 168, 89, 0.30)',
    pillBgDark: 'rgba(0, 168, 89, 0.20)',
    pillTextDark: '#6EE7B7',
    pillBorderDark: 'rgba(52, 211, 153, 0.35)',
    accentTextClass: 'text-[#008547] dark:text-emerald-400',
  },
  jazzcash: {
    id: 'jazzcash',
    platformLabel: 'JazzCash',
    primaryColor: '#D31118',
    secondaryColor: '#FFC72C',
    topBarBackground: 'linear-gradient(90deg, #D31118 0%, #D31118 72%, #FFC72C 100%)',
    headerTintLight: '#FFF8EB',
    headerTintDark: 'rgba(211, 17, 24, 0.14)',
    borderLight: 'rgba(211, 17, 24, 0.24)',
    borderDark: 'rgba(211, 17, 24, 0.35)',
    pillBgLight: '#FEE2E2',
    pillTextLight: '#A60D12',
    pillBorderLight: 'rgba(211, 17, 24, 0.28)',
    pillBgDark: 'rgba(211, 17, 24, 0.22)',
    pillTextDark: '#FCA5A5',
    pillBorderDark: 'rgba(248, 113, 113, 0.35)',
    accentTextClass: 'text-[#B80E14] dark:text-rose-400',
  },
  upaisa: {
    id: 'upaisa',
    platformLabel: 'UPaisa',
    primaryColor: '#F37021',
    secondaryColor: '#1E293B',
    topBarBackground: '#F37021',
    headerTintLight: '#FFF4EC',
    headerTintDark: 'rgba(243, 112, 33, 0.14)',
    borderLight: 'rgba(243, 112, 33, 0.28)',
    borderDark: 'rgba(243, 112, 33, 0.34)',
    pillBgLight: '#FFEDD5',
    pillTextLight: '#B44406',
    pillBorderLight: 'rgba(243, 112, 33, 0.30)',
    pillBgDark: 'rgba(243, 112, 33, 0.20)',
    pillTextDark: '#FDBA74',
    pillBorderDark: 'rgba(251, 146, 60, 0.35)',
    accentTextClass: 'text-[#C8530E] dark:text-orange-400',
  },
  sadapay: {
    id: 'sadapay',
    platformLabel: 'SadaPay',
    primaryColor: '#FF6B57',
    secondaryColor: '#00BFA5',
    topBarBackground: 'linear-gradient(90deg, #FF6B57 0%, #00BFA5 100%)',
    headerTintLight: '#FFF3F1',
    headerTintDark: 'rgba(255, 107, 87, 0.13)',
    borderLight: 'rgba(255, 107, 87, 0.28)',
    borderDark: 'rgba(0, 191, 165, 0.34)',
    pillBgLight: '#FFE4E0',
    pillTextLight: '#B83222',
    pillBorderLight: 'rgba(255, 107, 87, 0.32)',
    pillBgDark: 'rgba(0, 191, 165, 0.18)',
    pillTextDark: '#5EEAD4',
    pillBorderDark: 'rgba(45, 212, 191, 0.35)',
    accentTextClass: 'text-[#008C79] dark:text-teal-300',
  },
  nayapay: {
    id: 'nayapay',
    platformLabel: 'NayaPay',
    primaryColor: '#FF5722',
    secondaryColor: '#FF5722',
    topBarBackground: '#FF5722',
    headerTintLight: '#FFF2EE',
    headerTintDark: 'rgba(255, 87, 34, 0.14)',
    borderLight: 'rgba(255, 87, 34, 0.28)',
    borderDark: 'rgba(255, 87, 34, 0.35)',
    pillBgLight: '#FFE5DC',
    pillTextLight: '#B8340B',
    pillBorderLight: 'rgba(255, 87, 34, 0.30)',
    pillBgDark: 'rgba(255, 87, 34, 0.22)',
    pillTextDark: '#FDBA74',
    pillBorderDark: 'rgba(251, 146, 60, 0.35)',
    accentTextClass: 'text-[#D84315] dark:text-orange-400',
  },
  raqami: {
    id: 'raqami',
    platformLabel: 'Raqami Islamic',
    primaryColor: '#0B6E4F',
    secondaryColor: '#D4AF37',
    topBarBackground: 'linear-gradient(90deg, #0B6E4F 0%, #0B6E4F 76%, #D4AF37 100%)',
    headerTintLight: '#EEF7F4',
    headerTintDark: 'rgba(11, 110, 79, 0.18)',
    borderLight: 'rgba(11, 110, 79, 0.28)',
    borderDark: 'rgba(212, 175, 55, 0.34)',
    pillBgLight: '#DCF0E8',
    pillTextLight: '#074F39',
    pillBorderLight: 'rgba(11, 110, 79, 0.30)',
    pillBgDark: 'rgba(11, 110, 79, 0.26)',
    pillTextDark: '#6EE7B7',
    pillBorderDark: 'rgba(212, 175, 55, 0.38)',
    accentTextClass: 'text-[#0B6E4F] dark:text-emerald-400',
  },
  hbl: {
    id: 'hbl',
    platformLabel: 'HBL',
    primaryColor: '#008264',
    secondaryColor: '#008264',
    topBarBackground: '#008264',
    headerTintLight: '#ECF6F3',
    headerTintDark: 'rgba(0, 130, 100, 0.16)',
    borderLight: 'rgba(0, 130, 100, 0.28)',
    borderDark: 'rgba(0, 130, 100, 0.35)',
    pillBgLight: '#D8EFE9',
    pillTextLight: '#005A45',
    pillBorderLight: 'rgba(0, 130, 100, 0.30)',
    pillBgDark: 'rgba(0, 130, 100, 0.24)',
    pillTextDark: '#5EEAD4',
    pillBorderDark: 'rgba(45, 212, 191, 0.35)',
    accentTextClass: 'text-[#006B52] dark:text-emerald-400',
  },
  cash: {
    id: 'cash',
    platformLabel: 'Cash',
    primaryColor: '#15803D',
    secondaryColor: '#15803D',
    topBarBackground: '#15803D',
    headerTintLight: '#F0FDF4',
    headerTintDark: 'rgba(21, 128, 61, 0.16)',
    borderLight: 'rgba(21, 128, 61, 0.26)',
    borderDark: 'rgba(21, 128, 61, 0.35)',
    pillBgLight: '#DCFCE7',
    pillTextLight: '#14532D',
    pillBorderLight: 'rgba(21, 128, 61, 0.28)',
    pillBgDark: 'rgba(21, 128, 61, 0.24)',
    pillTextDark: '#86EFAC',
    pillBorderDark: 'rgba(74, 222, 128, 0.35)',
    accentTextClass: 'text-[#15803D] dark:text-emerald-400',
  },
  default: {
    id: 'default',
    platformLabel: null,
    primaryColor: '#0F766E',
    secondaryColor: '#475569',
    topBarBackground: '#0F766E',
    headerTintLight: '#F8FAFC',
    headerTintDark: 'rgba(15, 118, 110, 0.10)',
    borderLight: 'rgba(226, 232, 240, 0.9)',
    borderDark: 'rgba(30, 41, 59, 1)',
    pillBgLight: '#F1F5F9',
    pillTextLight: '#334155',
    pillBorderLight: 'rgba(148, 163, 184, 0.35)',
    pillBgDark: 'rgba(51, 65, 85, 0.45)',
    pillTextDark: '#CBD5E1',
    pillBorderDark: 'rgba(100, 116, 139, 0.40)',
    accentTextClass: 'text-teal-700 dark:text-teal-400',
  },
};

export function getAccountBrandTheme(
  accountName: string,
  accountType?: AccountType
): AccountBrandTheme {
  const normalized = (accountName || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const compact = normalized.replace(/\s+/g, '');

  // Check exact / prefix names first for combined names like "JazzCash / EasyPaisa"
  if (compact.startsWith('easypaisa')) return BRAND_THEMES.easypaisa;
  if (compact.startsWith('jazzcash')) return BRAND_THEMES.jazzcash;
  if (compact.startsWith('upaisa')) return BRAND_THEMES.upaisa;
  if (compact.startsWith('sadapay')) return BRAND_THEMES.sadapay;
  if (compact.startsWith('nayapay')) return BRAND_THEMES.nayapay;
  if (compact.startsWith('raqami')) return BRAND_THEMES.raqami;

  if (compact.includes('easypaisa')) return BRAND_THEMES.easypaisa;
  if (compact.includes('jazzcash')) return BRAND_THEMES.jazzcash;
  if (compact.includes('upaisa')) return BRAND_THEMES.upaisa;
  if (compact.includes('sadapay')) return BRAND_THEMES.sadapay;
  if (compact.includes('nayapay')) return BRAND_THEMES.nayapay;
  if (compact.includes('raqami')) return BRAND_THEMES.raqami;
  if (
    normalized === 'hbl' ||
    /\bhbl\b/.test(normalized) ||
    compact.includes('habibbank')
  ) {
    return BRAND_THEMES.hbl;
  }
  if (normalized === 'cash' || /\bcash\b/.test(normalized)) {
    return BRAND_THEMES.cash;
  }

  // Fallback uses default theme, adjusting cash accountType if unnamed cash-like type
  if (accountType === 'cash' && normalized === '') {
    return BRAND_THEMES.cash;
  }
  return BRAND_THEMES.default;
}
