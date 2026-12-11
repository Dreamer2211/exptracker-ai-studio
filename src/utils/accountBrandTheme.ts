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
  /** Bundled offline logo path under public/logos/, or null for generic icon fallback */
  logoUrl: string | null;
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
    logoUrl: '/logos/easypaisa.png',
    primaryColor: '#1DB954',
    secondaryColor: '#1E293B',
    topBarBackground: '#1DB954',
    headerTintLight: '#EBF9F0',
    headerTintDark: 'rgba(29, 185, 84, 0.14)',
    borderLight: 'rgba(29, 185, 84, 0.28)',
    borderDark: 'rgba(29, 185, 84, 0.34)',
    pillBgLight: '#DCF5E6',
    pillTextLight: '#0F6B30',
    pillBorderLight: 'rgba(29, 185, 84, 0.30)',
    pillBgDark: 'rgba(29, 185, 84, 0.20)',
    pillTextDark: '#6EE7B7',
    pillBorderDark: 'rgba(52, 211, 153, 0.35)',
    accentTextClass: 'text-[#128A3C] dark:text-emerald-400',
  },
  jazzcash: {
    id: 'jazzcash',
    platformLabel: 'JazzCash',
    logoUrl: '/logos/jazzcash.png',
    primaryColor: '#E11D2A',
    secondaryColor: '#FFC72C',
    topBarBackground: 'linear-gradient(90deg, #E11D2A 0%, #FFC72C 100%)',
    headerTintLight: '#FFF7E6',
    headerTintDark: 'rgba(225, 29, 42, 0.14)',
    borderLight: 'rgba(225, 29, 42, 0.24)',
    borderDark: 'rgba(225, 29, 42, 0.35)',
    pillBgLight: '#FEE2E2',
    pillTextLight: '#B0121D',
    pillBorderLight: 'rgba(225, 29, 42, 0.28)',
    pillBgDark: 'rgba(225, 29, 42, 0.22)',
    pillTextDark: '#FCA5A5',
    pillBorderDark: 'rgba(248, 113, 113, 0.35)',
    accentTextClass: 'text-[#C41420] dark:text-rose-400',
  },
  raqami: {
    id: 'raqami',
    platformLabel: 'Raqami Islamic',
    logoUrl: '/logos/raqami.png',
    primaryColor: '#4A2574',
    secondaryColor: '#7C3AED',
    topBarBackground: '#4A2574',
    headerTintLight: '#F3EFFA',
    headerTintDark: 'rgba(74, 37, 116, 0.24)',
    borderLight: 'rgba(74, 37, 116, 0.26)',
    borderDark: 'rgba(139, 92, 246, 0.36)',
    pillBgLight: '#EAE2F8',
    pillTextLight: '#4A2574',
    pillBorderLight: 'rgba(74, 37, 116, 0.28)',
    pillBgDark: 'rgba(74, 37, 116, 0.36)',
    pillTextDark: '#DDD6FE',
    pillBorderDark: 'rgba(167, 139, 250, 0.40)',
    accentTextClass: 'text-[#4A2574] dark:text-purple-300',
  },
  sadapay: {
    id: 'sadapay',
    platformLabel: 'SadaPay',
    logoUrl: '/logos/sadapay.png',
    primaryColor: '#2DD4BF',
    secondaryColor: '#FF6B57',
    topBarBackground: 'linear-gradient(90deg, #2DD4BF 0%, #FF6B57 100%)',
    headerTintLight: '#EFFCF9',
    headerTintDark: 'rgba(45, 212, 191, 0.13)',
    borderLight: 'rgba(45, 212, 191, 0.34)',
    borderDark: 'rgba(45, 212, 191, 0.34)',
    pillBgLight: '#D9F8F1',
    pillTextLight: '#0F766E',
    pillBorderLight: 'rgba(20, 184, 166, 0.32)',
    pillBgDark: 'rgba(45, 212, 191, 0.18)',
    pillTextDark: '#5EEAD4',
    pillBorderDark: 'rgba(45, 212, 191, 0.35)',
    accentTextClass: 'text-[#0F766E] dark:text-teal-300',
  },
  nayapay: {
    id: 'nayapay',
    platformLabel: 'NayaPay',
    logoUrl: '/logos/nayapay.png',
    primaryColor: '#FF4D15',
    secondaryColor: '#FF4D15',
    topBarBackground: '#FF4D15',
    headerTintLight: '#FFF1EC',
    headerTintDark: 'rgba(255, 77, 21, 0.14)',
    borderLight: 'rgba(255, 77, 21, 0.28)',
    borderDark: 'rgba(255, 77, 21, 0.35)',
    pillBgLight: '#FFE3D9',
    pillTextLight: '#B83006',
    pillBorderLight: 'rgba(255, 77, 21, 0.30)',
    pillBgDark: 'rgba(255, 77, 21, 0.22)',
    pillTextDark: '#FDBA74',
    pillBorderDark: 'rgba(251, 146, 60, 0.35)',
    accentTextClass: 'text-[#D63909] dark:text-orange-400',
  },
  upaisa: {
    id: 'upaisa',
    platformLabel: 'UPaisa',
    logoUrl: '/logos/upaisa.png',
    primaryColor: '#F58220',
    secondaryColor: '#334155',
    topBarBackground: '#F58220',
    headerTintLight: '#FFF5EC',
    headerTintDark: 'rgba(245, 130, 32, 0.14)',
    borderLight: 'rgba(245, 130, 32, 0.28)',
    borderDark: 'rgba(245, 130, 32, 0.34)',
    pillBgLight: '#FFEDD5',
    pillTextLight: '#B44D06',
    pillBorderLight: 'rgba(245, 130, 32, 0.30)',
    pillBgDark: 'rgba(245, 130, 32, 0.20)',
    pillTextDark: '#FDBA74',
    pillBorderDark: 'rgba(251, 146, 60, 0.35)',
    accentTextClass: 'text-[#C85A08] dark:text-orange-400',
  },
  hbl: {
    id: 'hbl',
    platformLabel: 'HBL',
    logoUrl: null,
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
    logoUrl: '/logos/wallet.png',
    primaryColor: '#15803D',
    secondaryColor: '#1E293B',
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
    logoUrl: null,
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
  if (compact.startsWith('raqami')) return BRAND_THEMES.raqami;
  if (compact.startsWith('sadapay')) return BRAND_THEMES.sadapay;
  if (compact.startsWith('nayapay')) return BRAND_THEMES.nayapay;
  if (compact.startsWith('upaisa')) return BRAND_THEMES.upaisa;

  if (compact.includes('easypaisa')) return BRAND_THEMES.easypaisa;
  if (compact.includes('jazzcash')) return BRAND_THEMES.jazzcash;
  if (compact.includes('raqami')) return BRAND_THEMES.raqami;
  if (compact.includes('sadapay')) return BRAND_THEMES.sadapay;
  if (compact.includes('nayapay')) return BRAND_THEMES.nayapay;
  if (compact.includes('upaisa')) return BRAND_THEMES.upaisa;
  if (
    normalized === 'hbl' ||
    /\bhbl\b/.test(normalized) ||
    compact.includes('habibbank')
  ) {
    return BRAND_THEMES.hbl;
  }
  if (
    normalized === 'cash' ||
    normalized === 'wallet' ||
    /\bcash\b/.test(normalized) ||
    /\bwallet\b/.test(normalized)
  ) {
    return BRAND_THEMES.cash;
  }

  if (accountType === 'cash' && normalized === '') {
    return BRAND_THEMES.cash;
  }
  return BRAND_THEMES.default;
}
