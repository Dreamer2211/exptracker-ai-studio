export type CategoryType = 'income' | 'expense';
export type TransactionType = CategoryType | 'transfer';
export type LoanEntryType = 'lent' | 'repayment';
export type ShareScope = 'transactions' | 'loan' | 'combined';
export type AccountType = 'cash' | 'mobile_wallet' | 'bank' | 'card' | 'other';
export type RecurringFrequency = 'daily' | 'weekly' | 'monthly';
export type UniversityFeeStatus = 'paid' | 'partial' | 'pending';
export type AttachmentParentType = 'entry' | 'universityFee';
export type AppThemeMode = 'light' | 'dark';
export type UserRole = 'owner' | 'viewer';
export type FlowTimeRange =
  | 'this_week'
  | 'this_month'
  | '3_months'
  | '6_months'
  | '1_year'
  | 'all_time';

export type ViewerMonthScope =
  | 'all'
  | 'current_month'
  | 'last_3_months'
  | 'specific_months';

export interface ViewerPermissions {
  canViewSummary: boolean;
  canViewTransactions: boolean;
  canViewAccounts: boolean;
  canViewWaqasLoan: boolean;
  canViewUniFee: boolean;
  canViewRecurring: boolean;
  sharedOnly: boolean;
  monthScope: ViewerMonthScope;
  allowedMonths: string[];
}

export const DEFAULT_VIEWER_PERMISSIONS: ViewerPermissions = {
  canViewSummary: true,
  canViewTransactions: true,
  canViewAccounts: true,
  canViewWaqasLoan: true,
  canViewUniFee: true,
  canViewRecurring: true,
  sharedOnly: false,
  monthScope: 'all',
  allowedMonths: [],
};

export function normalizeViewerPermissions(
  raw?: Partial<ViewerPermissions> | null
): ViewerPermissions {
  const scope = raw?.monthScope;
  const monthScope: ViewerMonthScope =
    scope === 'current_month' ||
    scope === 'last_3_months' ||
    scope === 'specific_months'
      ? scope
      : 'all';

  const allowedMonths = Array.isArray(raw?.allowedMonths)
    ? Array.from(
        new Set(
          raw.allowedMonths.filter(
            (m): m is string => typeof m === 'string' && /^[0-9]{4}-[0-9]{2}$/.test(m)
          )
        )
      )
        .sort((a, b) => b.localeCompare(a))
        .slice(0, 36)
    : [];

  return {
    canViewSummary: raw?.canViewSummary !== false,
    canViewTransactions: raw?.canViewTransactions !== false,
    canViewAccounts: raw?.canViewAccounts !== false,
    canViewWaqasLoan: raw?.canViewWaqasLoan !== false,
    canViewUniFee: raw?.canViewUniFee !== false,
    canViewRecurring: raw?.canViewRecurring !== false,
    sharedOnly: raw?.sharedOnly === true,
    monthScope,
    allowedMonths,
  };
}

export interface ViewerAccessRecord {
  id: string; // normalized lowercase viewer email
  ownerUid: string;
  ownerEmail: string;
  viewerEmail: string;
  label: string;
  role: 'viewer';
  active: boolean;
  permissions?: ViewerPermissions;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LedgerEntry {
  id: string;
  ownerId: string;
  txCode?: string;
  includeInShare?: boolean;
  recurringRuleId?: string;
  type: TransactionType;
  amount: number;
  category: string;
  subcategory?: string;
  date: string; // YYYY-MM-DD
  monthKey: string; // YYYY-MM
  paymentMethod: string;
  transferToAccount?: string;
  attachmentId?: string;
  description: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface EntryInput {
  txCode?: string;
  includeInShare: boolean;
  recurringRuleId?: string;
  type: TransactionType;
  amount: number;
  category: string;
  subcategory: string;
  date: string;
  paymentMethod: string;
  transferToAccount?: string;
  attachmentId?: string;
  description: string;
}

export interface RecurringRule {
  id: string;
  ownerId: string;
  title: string;
  type: CategoryType;
  amount: number;
  category: string;
  subcategory?: string;
  paymentMethod: string;
  description: string;
  frequency: RecurringFrequency;
  interval: number;
  startDate: string; // YYYY-MM-DD
  endDate: string; // '' or YYYY-MM-DD
  forecastMonths: number; // 1..12
  includeInShare: boolean;
  active: boolean;
  skippedDates: string[]; // YYYY-MM-DD dates deleted manually so they are not re-generated
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RecurringRuleInput {
  title: string;
  type: CategoryType;
  amount: number;
  category: string;
  subcategory: string;
  paymentMethod: string;
  description: string;
  frequency: RecurringFrequency;
  interval: number;
  startDate: string;
  endDate: string;
  forecastMonths: number;
  includeInShare: boolean;
  active: boolean;
}

export interface WaqasLoanEntry {
  id: string;
  ownerId: string;
  loanCode: string;
  entryType: LoanEntryType;
  amount: number;
  purpose: string;
  date: string; // YYYY-MM-DD
  paymentMethod: string;
  description: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface WaqasLoanWithBalance extends WaqasLoanEntry {
  runningBalance: number;
}

export interface WaqasLoanInput {
  loanCode?: string;
  entryType: LoanEntryType;
  amount: number;
  purpose: string;
  date: string;
  paymentMethod: string;
  description: string;
}

export interface WaqasLoanCompanionExpense {
  category: string;
  subcategory: string;
}

export interface UniversityFeeInstallment {
  id: string;
  installmentLabel: string;
  amount: number;
  date: string; // YYYY-MM-DD
  paymentMethod: string;
  notes: string;
  attachmentId?: string;
  linkedEntryId?: string;
  logAsExpense?: boolean;
}

export interface UniversityFeeEntry {
  id: string;
  ownerId: string;
  challanCode: string;
  semester: string;
  feeHead: string;
  status: UniversityFeeStatus;
  amount: number;
  paidAmount: number;
  date: string; // YYYY-MM-DD
  dueDate: string; // '' or YYYY-MM-DD
  paymentMethod: string;
  notes: string;
  attachmentId?: string;
  logAsExpense: boolean;
  linkedEntryId?: string;
  installments?: UniversityFeeInstallment[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UniversityFeeInput {
  challanCode?: string;
  semester: string;
  feeHead: string;
  status: UniversityFeeStatus;
  amount: number;
  paidAmount?: number;
  date: string;
  dueDate: string;
  paymentMethod: string;
  notes: string;
  attachmentId?: string;
  logAsExpense: boolean;
  linkedEntryId?: string;
  installments?: UniversityFeeInstallment[];
}

export interface UniversityFeeSettings {
  ownerId: string;
  institutionName: string;
  programName: string;
  totalFeeTarget: number;
  customFeeHeads: string[];
  defaultLogAsExpense: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AttachmentRecord {
  id: string;
  ownerId: string;
  parentType: AttachmentParentType;
  parentId: string;
  mimeType: 'image/jpeg';
  dataUrl: string;
  width: number;
  height: number;
  sizeBytes: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface QuickLogTemplate {
  id: string;
  label: string;
  type: TransactionType;
  category: string;
  subcategory: string;
  paymentMethod: string;
  transferToAccount?: string;
  defaultAmount?: number;
  notes?: string;
}

export interface MonthlyConfig {
  monthKey: string;
  ownerId: string;
  openingBalance: number;
  categoryBudgets: Record<string, number>;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserCategory {
  id: string;
  ownerId: string;
  name: string;
  type: CategoryType;
  subcategories: string[];
  sortOrder: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserAccount {
  id: string;
  ownerId: string;
  name: string;
  accountType: AccountType;
  openingBalance: number;
  sortOrder: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserAccountInput {
  name: string;
  accountType: AccountType;
  openingBalance: number;
  sortOrder?: number;
}

export interface AccountSummary {
  id: string | null; // null when auto-detected from entries/loans before saving explicitly
  name: string;
  accountType: AccountType;
  openingBalance: number;
  totalIncome: number;
  totalExpense: number;
  totalTransferIn?: number;
  totalTransferOut?: number;
  totalLoanInflow: number;
  totalLoanOutflow: number;
  periodInflow?: number;
  periodOutflow?: number;
  currentBalance: number;
  transactionCount: number;
  loanCount: number;
  isSaved: boolean;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  currency: string;
  ledgerTitle: string;
  shareEnabled: boolean;
  shareToken: string;
  txShareEnabled?: boolean;
  txShareToken?: string;
  loanShareEnabled?: boolean;
  loanShareToken?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SharedLedgerMeta {
  shareToken: string;
  ownerId: string;
  scope: ShareScope;
  ledgerTitle: string;
  currency: string;
  enabled: boolean;
}

// Synchronized verbatim with firebase-blueprint.json
export const VALIDATION_LIMITS = {
  DISPLAY_NAME_MIN: 1,
  DISPLAY_NAME_MAX: 80,
  LEDGER_TITLE_MIN: 1,
  LEDGER_TITLE_MAX: 80,
  CATEGORY_MIN: 1,
  CATEGORY_MAX: 40,
  SUBCATEGORY_MAX: 40,
  MAX_SUBCATEGORIES: 50,
  LOAN_PURPOSE_MIN: 1,
  LOAN_PURPOSE_MAX: 60,
  CODE_MAX: 24,
  PAYMENT_METHOD_MIN: 1,
  PAYMENT_METHOD_MAX: 40,
  DESCRIPTION_MAX: 300,
  AMOUNT_MAX: 1000000000,
  MAX_BUDGET_KEYS: 60,
  RECURRING_TITLE_MIN: 1,
  RECURRING_TITLE_MAX: 80,
  MIN_INTERVAL: 1,
  MAX_INTERVAL: 365,
  MIN_FORECAST_MONTHS: 1,
  MAX_FORECAST_MONTHS: 12,
  MAX_SKIPPED_DATES: 100,
  UNI_INSTITUTION_MAX: 120,
  UNI_PROGRAM_MAX: 120,
  UNI_SEMESTER_MAX: 40,
  UNI_FEE_HEAD_MAX: 60,
  UNI_MAX_FEE_HEADS: 40,
  UNI_INSTALLMENT_LABEL_MAX: 40,
  UNI_MAX_INSTALLMENTS: 30,
  ATTACHMENT_DATA_URL_MAX: 450000,
  VIEWER_LABEL_MAX: 80,
  EMAIL_MAX: 200,
  DATE_PATTERN: /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/,
  MONTH_KEY_PATTERN: /^[0-9]{4}-[0-9]{2}$/,
  CURRENCY_PATTERN: /^[A-Z]{3}$/,
  TOKEN_PATTERN: /^[a-zA-Z0-9_-]{16,64}$/,
} as const;

export const DEFAULT_CURRENCY = 'PKR';

export const DEFAULT_UNIVERSITY_FEE_HEADS: string[] = [
  'Tuition Fee',
  'Admission / Registration',
  'Lab & Library',
  'Examination Fee',
  'Transport',
  'Other',
];

export const DEFAULT_UNIVERSITY_SEMESTERS: string[] = [
  'Semester 1',
  'Semester 2',
  'Semester 3',
  'Semester 4',
  'Semester 5',
  'Semester 6',
  'Semester 7',
  'Semester 8',
  'Annual / Other',
];

export const DEFAULT_UNIVERSITY_FEE_SETTINGS: Omit<UniversityFeeSettings, 'ownerId'> = {
  institutionName: 'Abasyn University Islamabad Campus',
  programName: 'BS Civil Engineering',
  totalFeeTarget: 0,
  customFeeHeads: [...DEFAULT_UNIVERSITY_FEE_HEADS],
  defaultLogAsExpense: true,
};

export const DEFAULT_QUICK_LOG_TEMPLATES: QuickLogTemplate[] = [
  {
    id: 'tpl-feeder-bus',
    label: 'Feeder Bus Fare',
    type: 'expense',
    category: 'University Travel',
    subcategory: 'Local Bus / Van',
    paymentMethod: 'Cash',
    notes: 'Feeder Bus Fare',
  },
  {
    id: 'tpl-haripur-hiace',
    label: 'Haripur Hiace Van',
    type: 'expense',
    category: 'University Travel',
    subcategory: 'Intercity / Shuttle',
    paymentMethod: 'Cash',
    notes: 'Haripur Hiace Van',
  },
  {
    id: 'tpl-uni-canteen',
    label: 'University Canteen',
    type: 'expense',
    category: 'Food & Dining',
    subcategory: 'Campus Canteen',
    paymentMethod: 'Cash',
    notes: 'University Canteen',
  },
  {
    id: 'tpl-mobile-package',
    label: 'Mobile Package',
    type: 'expense',
    category: 'Utilities & Bills',
    subcategory: 'Mobile Load / Data',
    paymentMethod: 'JazzCash / EasyPaisa',
    notes: 'Mobile Package',
  },
];

export interface DefaultCategorySeed {
  name: string;
  type: CategoryType;
  subcategories: string[];
}

export const DEFAULT_CATEGORIES: DefaultCategorySeed[] = [
  // Expense Categories (University Travel & Food & Dining aligned with November_Expense_Tracker_v3)
  {
    name: 'University Travel',
    type: 'expense',
    subcategories: [
      'Local Bus / Van',
      'Rickshaw / Qingqi',
      'Ride-Hailing (Bykea/InDrive)',
      'Intercity / Shuttle',
      'Fuel',
    ],
  },
  {
    name: 'Food & Dining',
    type: 'expense',
    subcategories: ['Campus Canteen', 'Tea & Snacks', 'Restaurant / Takeout', 'Hostel Mess'],
  },
  {
    name: 'Groceries',
    type: 'expense',
    subcategories: ['Supermarket', 'Fruits & Vegetables', 'Bakery & Dairy'],
  },
  {
    name: 'Education',
    type: 'expense',
    subcategories: ['Books & Photocopies', 'Semester / Tuition Fee', 'Stationery'],
  },
  {
    name: 'Utilities & Bills',
    type: 'expense',
    subcategories: ['Mobile Load / Data', 'Electricity', 'Internet / Wi-Fi', 'Gas & Water'],
  },
  {
    name: 'Housing & Rent',
    type: 'expense',
    subcategories: ['Hostel / Room Rent', 'Maintenance'],
  },
  {
    name: 'Healthcare',
    type: 'expense',
    subcategories: ['Pharmacy / Medicine', 'Doctor Visit'],
  },
  {
    name: 'Shopping',
    type: 'expense',
    subcategories: ['Clothing', 'Electronics', 'Personal Care'],
  },
  {
    name: 'Entertainment',
    type: 'expense',
    subcategories: ['Outings', 'Subscriptions'],
  },
  {
    name: 'Other',
    type: 'expense',
    subcategories: [],
  },
  // Income Categories
  {
    name: 'Salary',
    type: 'income',
    subcategories: ['Monthly Salary', 'Internship Stipend'],
  },
  {
    name: 'Allowance / Pocket Money',
    type: 'income',
    subcategories: ['Family Support', 'Hostel Allowance'],
  },
  {
    name: 'Freelance',
    type: 'income',
    subcategories: ['Client Project', 'Part-Time Work'],
  },
  {
    name: 'Business',
    type: 'income',
    subcategories: ['Sales', 'Commission'],
  },
  {
    name: 'Investments',
    type: 'income',
    subcategories: ['Profit', 'Dividends'],
  },
  {
    name: 'Bonus & Gifts',
    type: 'income',
    subcategories: ['Eidi / Gift', 'Scholarship / Award'],
  },
  {
    name: 'Refunds',
    type: 'income',
    subcategories: [],
  },
  {
    name: 'Other',
    type: 'income',
    subcategories: [],
  },
];

export const LOAN_PURPOSE_SUGGESTIONS = [
  'Personal Loan',
  'Emergency Help',
  'Travel / Fuel',
  'Food / Canteen',
  'Hostel / Rent',
  'Partial Repayment',
  'Full Settlement',
  'Other',
] as const;

export const PAYMENT_METHODS = [
  'Cash',
  'JazzCash / EasyPaisa',
  'SadaPay / NayaPay',
  'Bank Account',
  'Debit Card',
  'Credit Card',
  'Raast / Instant Pay',
  'Check',
] as const;

export const DIRECT_THIRD_PARTY_METHOD = 'Direct / Third-Party';

export function isNonAccountPaymentMethod(method?: string | null): boolean {
  const key = (method || '').trim().toLowerCase();
  return (
    key === 'direct / third-party' ||
    key === 'direct to university' ||
    key === 'direct / no account' ||
    key === 'third-party'
  );
}

export const DEFAULT_ACCOUNTS: Array<{
  name: string;
  accountType: AccountType;
  openingBalance: number;
}> = [
  { name: 'Cash', accountType: 'cash', openingBalance: 0 },
  { name: 'JazzCash / EasyPaisa', accountType: 'mobile_wallet', openingBalance: 0 },
  { name: 'SadaPay / NayaPay', accountType: 'mobile_wallet', openingBalance: 0 },
  { name: 'Bank Account', accountType: 'bank', openingBalance: 0 },
];
