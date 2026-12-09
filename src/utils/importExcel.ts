import * as XLSX from 'xlsx';
import {
  extractCustomTransferNote,
  formatTransferDescription,
  formatTransferRouteLabel,
  inferAccountType,
} from '../services/ledgerService';
import {
  VALIDATION_LIMITS,
  type AccountType,
  type EntryInput,
  type LedgerEntry,
  type LoanEntryType,
  type TransactionType,
  type UserAccount,
  type UserAccountInput,
  type WaqasLoanEntry,
  type WaqasLoanInput,
} from '../types';

export type ImportMatchStatus = 'new' | 'exact_duplicate' | 'date_mismatch';

export interface ParsedImportEntry {
  rowNumber: number;
  input: EntryInput;
  isDuplicate: boolean;
  matchStatus: ImportMatchStatus;
  matchedExistingId?: string;
  matchedExistingDate?: string;
  duplicateReason?: string;
}

export interface ParsedImportLoan {
  rowNumber: number;
  input: WaqasLoanInput;
  isDuplicate: boolean;
  matchStatus: ImportMatchStatus;
  matchedExistingId?: string;
  matchedExistingDate?: string;
  duplicateReason?: string;
}

export interface ParsedImportAccount {
  input: UserAccountInput;
  isExisting: boolean;
  explicitOpeningBalance: boolean;
}

export interface ParsedExcelWorkbook {
  fileName: string;
  entries: ParsedImportEntry[];
  loans: ParsedImportLoan[];
  accounts: ParsedImportAccount[];
  discoveredCategories: Array<{ type: TransactionType; category: string; subcategory: string }>;
  detectedBudgets: Record<string, number>;
  detectedCategoryGroups: Record<string, string>;
  detectedOpeningBalance: number | null;
  detectedMonthKeys: string[];
  dashboardMonthKey: string | null;
  warnings: string[];
}

export const DIRECT_TO_UNIVERSITY_METHOD = 'Direct to University';

function normHeader(val: unknown): string {
  return String(val ?? '')
    .trim()
    .toLowerCase()
    .replace(/\(pkr\)|\(rs\.?\)|\(optional\)|\(transfers only\)|\(fee only\)|\(auto\)|\(days\)|\?/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseNumericAmount(val: unknown): number | null {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : null;
  }
  const str = String(val ?? '')
    .replace(/rs\.?|pkr|,|\s+/gi, '')
    .trim();
  if (!str) return null;
  const parsed = Number(str);
  return Number.isFinite(parsed) ? parsed : null;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function isValidCalendarDate(y: number, m: number, d: number): boolean {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1) return false;
  const maxDays = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return d <= maxDays;
}

function normalizeTwoDigitYear(yy: number): number {
  return yy >= 70 ? 1900 + yy : 2000 + yy;
}

export function parseExcelDate(val: unknown, date1904 = false): string | null {
  if (val === null || val === undefined || val === '') return null;

  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    // Prefer UTC components when representing midnight UTC, otherwise local components
    const isUtcMidnight =
      val.getUTCHours() === 0 &&
      val.getUTCMinutes() === 0 &&
      val.getUTCSeconds() === 0 &&
      val.getUTCMilliseconds() === 0;
    const isLocalMidnight =
      val.getHours() === 0 &&
      val.getMinutes() === 0 &&
      val.getSeconds() === 0 &&
      val.getMilliseconds() === 0;
    const useUtc = isUtcMidnight && !isLocalMidnight;
    const y = useUtc ? val.getUTCFullYear() : val.getFullYear();
    const m = (useUtc ? val.getUTCMonth() : val.getMonth()) + 1;
    const d = useUtc ? val.getUTCDate() : val.getDate();
    if (isValidCalendarDate(y, m, d)) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  if (typeof val === 'number' && Number.isFinite(val) && val > 1 && val < 2958466) {
    const parsed = XLSX.SSF.parse_date_code(val, { date1904 });
    if (parsed && isValidCalendarDate(parsed.y, parsed.m, parsed.d)) {
      return `${parsed.y}-${pad2(parsed.m)}-${pad2(parsed.d)}`;
    }
  }

  const raw = String(val).trim();
  if (!raw) return null;

  // Numeric Excel serial passed as string (e.g. "46303" or "46303.5")
  if (/^\d{5}(?:\.\d+)?$/.test(raw)) {
    const serial = Number(raw);
    if (Number.isFinite(serial) && serial > 1 && serial < 2958466) {
      const parsed = XLSX.SSF.parse_date_code(serial, { date1904 });
      if (parsed && isValidCalendarDate(parsed.y, parsed.m, parsed.d)) {
        return `${parsed.y}-${pad2(parsed.m)}-${pad2(parsed.d)}`;
      }
    }
  }

  // YYYY-MM-DD, YYYY/MM/DD, YYYY.MM.DD (with optional T... or time suffix)
  const isoMatch = raw.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:$|[\sT].*)/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (isValidCalendarDate(y, m, d)) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  // DD-MMM-YYYY / DD MMM YYYY / DD-MMM-YY (e.g. "08-Oct-2026" or "8 Oct 26")
  const dMonY = raw.match(/^(\d{1,2})[\s-]+([A-Za-z]+)[\s,-]+(\d{2}|\d{4})(?:$|[\sT].*)/);
  if (dMonY) {
    const d = Number(dMonY[1]);
    const m = MONTH_NAME_MAP[dMonY[2].toLowerCase()];
    const rawY = Number(dMonY[3]);
    const y = dMonY[3].length === 2 ? normalizeTwoDigitYear(rawY) : rawY;
    if (m && isValidCalendarDate(y, m, d)) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  // MMM DD, YYYY (e.g. "Oct 8, 2026" or "October 8 2026")
  const monDY = raw.match(/^([A-Za-z]+)[\s-]+(\d{1,2})(?:st|nd|rd|th)?[\s,]+(\d{2}|\d{4})(?:$|[\sT].*)/);
  if (monDY) {
    const m = MONTH_NAME_MAP[monDY[1].toLowerCase()];
    const d = Number(monDY[2]);
    const rawY = Number(monDY[3]);
    const y = monDY[3].length === 2 ? normalizeTwoDigitYear(rawY) : rawY;
    if (m && isValidCalendarDate(y, m, d)) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY or MM/DD/YYYY (with optional time suffix or 2-digit year)
  const dmyMatch = raw.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2}|\d{4})(?:$|[\sT].*)/);
  if (dmyMatch) {
    const p1 = Number(dmyMatch[1]);
    const p2 = Number(dmyMatch[2]);
    const rawY = Number(dmyMatch[3]);
    const y = dmyMatch[3].length === 2 ? normalizeTwoDigitYear(rawY) : rawY;
    const day = p2 > 12 ? p2 : p1;
    const month = p2 > 12 ? p1 : p2;
    if (isValidCalendarDate(y, month, day)) {
      return `${y}-${pad2(month)}-${pad2(day)}`;
    }
  }

  return null;
}

function isSummaryOrTotalRow(cells: unknown[]): boolean {
  const firstNonEmpty = cells.map((c) => String(c ?? '').trim().toLowerCase()).find(Boolean) || '';
  if (!firstNonEmpty) return true;
  if (firstNonEmpty === 'total' || firstNonEmpty === 'year total' || firstNonEmpty === 'summary by type') {
    return true;
  }
  const joined = cells
    .map((c) => String(c ?? '').trim().toLowerCase())
    .filter(Boolean)
    .join(' ');
  if (!joined) return true;
  const totalPrefixes = [
    'total income',
    'total expense',
    'total expenses',
    'net cash flow',
    'total lent',
    'total repaid',
    'total repayment',
    'closing balance',
    'grand total',
    'total net worth',
    'total across all accounts',
    'scheduled installments',
  ];
  return totalPrefixes.some((p) => joined.startsWith(p) || joined.includes(` ${p}`));
}

function findHeaderRowIndex(
  rows: unknown[][],
  requiredTokens: string[][],
  scanLimitOverride = 40
): { rowIndex: number; colMap: Record<string, number> } | null {
  const scanLimit = Math.min(rows.length, scanLimitOverride);
  for (let r = 0; r < scanLimit; r++) {
    const row = rows[r] || [];
    const colMap: Record<string, number> = {};
    row.forEach((cell, idx) => {
      const h = normHeader(cell);
      if (h && colMap[h] === undefined) {
        colMap[h] = idx;
      }
    });
    const entries = Object.entries(colMap);
    const usedCols = new Set<number>();
    let matchesAll = true;
    for (const tokenGroup of requiredTokens) {
      const match =
        entries.find(([k, idx]) => !usedCols.has(idx) && tokenGroup.some((tok) => k === tok)) ||
        entries.find(([k, idx]) => !usedCols.has(idx) && tokenGroup.some((tok) => k.includes(tok)));
      if (!match) {
        matchesAll = false;
        break;
      }
      usedCols.add(match[1]);
    }
    if (matchesAll) {
      return { rowIndex: r, colMap };
    }
  }
  return null;
}

function getColValue(row: unknown[], colMap: Record<string, number>, candidates: string[]): unknown {
  for (const cand of candidates) {
    if (colMap[cand] !== undefined) {
      return row[colMap[cand]];
    }
  }
  for (const [header, idx] of Object.entries(colMap)) {
    if (candidates.some((cand) => header.includes(cand))) {
      return row[idx];
    }
  }
  return undefined;
}

function getExactOrWordColValue(
  row: unknown[],
  colMap: Record<string, number>,
  exactCandidates: string[],
  fallbackIncludes: string[] = []
): unknown {
  for (const cand of exactCandidates) {
    if (colMap[cand] !== undefined) {
      return row[colMap[cand]];
    }
  }
  for (const [header, idx] of Object.entries(colMap)) {
    if (fallbackIncludes.some((cand) => header.includes(cand))) {
      return row[idx];
    }
  }
  return undefined;
}

function normalizeTextKey(str: string): string {
  return str.trim().toLowerCase().replace(/\s+/g, ' ');
}

function parseAccountTypeLabel(raw: unknown, accountName: string): AccountType {
  const text = String(raw ?? '').trim().toLowerCase();
  if (text === 'cash') return 'cash';
  if (
    text.includes('mobile') ||
    text.includes('e wallet') ||
    text.includes('e-wallet') ||
    text.includes('wallet') ||
    text.includes('savings') ||
    text.includes('jazz') ||
    text.includes('easy')
  ) {
    return 'mobile_wallet';
  }
  if (text.includes('bank')) return 'bank';
  if (text.includes('card')) return 'card';
  if (text === 'other') return 'other';
  return inferAccountType(accountName);
}

function shouldSkipNonEntrySheet(lowerSheetName: string): boolean {
  return (
    lowerSheetName.includes('how to use') ||
    lowerSheetName.includes('instruction') ||
    lowerSheetName.includes('breakdown') ||
    lowerSheetName.includes('university fee') ||
    lowerSheetName.includes('fee receipt') ||
    lowerSheetName === 'fee' ||
    lowerSheetName === 'receipts'
  );
}

function daysDiffISO(a: string, b: string): number {
  const pa = a.split('-').map(Number);
  const pb = b.split('-').map(Number);
  if (pa.length !== 3 || pb.length !== 3) return 9999;
  const ta = Date.UTC(pa[0], pa[1] - 1, pa[2]);
  const tb = Date.UTC(pb[0], pb[1] - 1, pb[2]);
  return Math.round(Math.abs(ta - tb) / 86400000);
}

function doesDayMatchWithClamp(existingDate: string, excelDate: string): boolean {
  const existingDay = Number(existingDate.slice(8, 10));
  const excelDay = Number(excelDate.slice(8, 10));
  if (!Number.isFinite(existingDay) || !Number.isFinite(excelDay)) return false;
  if (existingDay === excelDay) return true;
  // Also allow month-end clamping (e.g. 31 remapped into a 30-day month like Feb/Nov/Apr/Jun/Sep)
  const [eyStr, emStr] = existingDate.split('-');
  const ey = Number(eyStr);
  const em = Number(emStr);
  if (Number.isFinite(ey) && Number.isFinite(em)) {
    const existingMonthMaxDay = new Date(Date.UTC(ey, em, 0)).getUTCDate();
    if (excelDay > existingMonthMaxDay && existingDay === existingMonthMaxDay) {
      return true;
    }
  }
  return false;
}

export async function parseExcelWorkbook(
  file: File,
  existingEntries: LedgerEntry[],
  existingLoans: WaqasLoanEntry[],
  existingAccounts: UserAccount[],
  fallbackMonthKey: string
): Promise<ParsedExcelWorkbook> {
  const buffer = await file.arrayBuffer();
  // Read with cellDates: false so numeric Excel date cells remain pure serial numbers
  // and never suffer JS Date UTC/local timezone shifts.
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: false });
  const is1904 = Boolean(
    (workbook.Workbook?.WBProps as { date1904?: boolean } | undefined)?.date1904
  );

  const warnings: string[] = [];
  const rawEntries: Array<{ rowNumber: number; input: EntryInput }> = [];
  const rawLoans: Array<{ rowNumber: number; input: WaqasLoanInput }> = [];
  const accountMap = new Map<string, ParsedImportAccount>();
  const categorySet = new Map<string, { type: TransactionType; category: string; subcategory: string }>();
  const detectedBudgets: Record<string, number> = {};
  const detectedCategoryGroups: Record<string, string> = {};
  const monthKeySet = new Set<string>();
  let dashboardMonthKey: string | null = null;
  let detectedOpeningBalance: number | null = null;
  let explicitSummaryOpening: number | null = null;

  const existingAccountKeys = new Set(
    existingAccounts.map((a) => a.name.trim().toLowerCase())
  );

  const registerAccount = (
    nameRaw: string,
    accountType?: AccountType,
    openingBalance?: number,
    explicitOpening = false
  ) => {
    const cleanName = nameRaw.trim().slice(0, VALIDATION_LIMITS.PAYMENT_METHOD_MAX);
    if (
      !cleanName ||
      cleanName === '—' ||
      cleanName === '-' ||
      cleanName.toLowerCase() === DIRECT_TO_UNIVERSITY_METHOD.toLowerCase()
    ) {
      return;
    }
    const key = cleanName.toLowerCase();
    const existing = accountMap.get(key);
    if (!existing) {
      accountMap.set(key, {
        input: {
          name: cleanName,
          accountType: accountType || inferAccountType(cleanName),
          openingBalance: openingBalance ?? 0,
        },
        isExisting: existingAccountKeys.has(key),
        explicitOpeningBalance: explicitOpening,
      });
    } else if (explicitOpening) {
      existing.input.openingBalance = openingBalance ?? existing.input.openingBalance;
      existing.explicitOpeningBalance = true;
      if (accountType) existing.input.accountType = accountType;
    } else if (
      openingBalance !== undefined &&
      openingBalance !== 0 &&
      existing.input.openingBalance === 0
    ) {
      existing.input.openingBalance = openingBalance;
      if (accountType) existing.input.accountType = accountType;
    }
  };

  const registerCategory = (type: TransactionType, categoryRaw: string, subcategoryRaw = '') => {
    const category = categoryRaw.trim().slice(0, VALIDATION_LIMITS.CATEGORY_MAX);
    if (!category || type === 'transfer' || category.toLowerCase() === 'transfer') return;
    const subcategory = subcategoryRaw.trim().slice(0, VALIDATION_LIMITS.SUBCATEGORY_MAX);
    const key = `${type}::${category.toLowerCase()}::${subcategory.toLowerCase()}`;
    if (!categorySet.has(key)) {
      categorySet.set(key, { type, category, subcategory });
    }
  };

  const pushParsedEntry = (rowNumber: number, input: EntryInput) => {
    rawEntries.push({ rowNumber, input });
  };

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
    if (rows.length === 0) continue;

    const lowerSheetName = sheetName.trim().toLowerCase();

    // 0. Skip non-entry sheets (How to use, Instructions, Category Breakdown, University Fee, Fee Receipts)
    if (shouldSkipNonEntrySheet(lowerSheetName)) {
      continue;
    }

    // 1. Dashboard sheet: extract "Month to view" and skip table parsing
    if (lowerSheetName.includes('dashboard')) {
      for (let r = 0; r < Math.min(rows.length, 15); r++) {
        const row = rows[r] || [];
        const label = String(row[0] ?? '').trim().toLowerCase();
        if (label.includes('month to view') || label.includes('month start')) {
          const d = parseExcelDate(row[1], is1904);
          if (d) {
            const mk = d.slice(0, 7);
            monthKeySet.add(mk);
            if (!dashboardMonthKey) dashboardMonthKey = mk;
          }
        }
      }
      continue;
    }

    // 2. Monthly Summary sheet (extract Opening Balance if ExpTracker format; skip Student Tracker yearly table)
    if (lowerSheetName.includes('summary')) {
      for (const row of rows) {
        const label = String(row[0] ?? '').trim().toLowerCase();
        if (label === 'opening balance' || label.startsWith('opening balance')) {
          const val = parseNumericAmount(row[1]);
          if (val !== null) {
            explicitSummaryOpening = Math.round(val * 100) / 100;
            break;
          }
        }
      }
      continue;
    }

    // 3. Categories / Lists sheet (extract expense & income categories + groups)
    const listsHeader = findHeaderRowIndex(rows, [['expense categories'], ['income categories']]);
    if (lowerSheetName.includes('categor') || lowerSheetName.includes('list') || listsHeader) {
      if (listsHeader) {
        const expCol = listsHeader.colMap['expense categories'];
        const grpCol = listsHeader.colMap['group'];
        const incCol = listsHeader.colMap['income categories'];
        for (let r = listsHeader.rowIndex + 1; r < rows.length; r++) {
          const row = rows[r] || [];
          const joined = row.map((c) => String(c ?? '').trim()).join('');
          if (!joined) continue;
          const expName = expCol !== undefined ? String(row[expCol] ?? '').trim() : '';
          if (expName && expName.length <= VALIDATION_LIMITS.CATEGORY_MAX && !expName.toLowerCase().startsWith('edit names')) {
            registerCategory('expense', expName);
            const grp = grpCol !== undefined ? String(row[grpCol] ?? '').trim() : '';
            if (grp) detectedCategoryGroups[expName] = grp;
          }
          const incName = incCol !== undefined ? String(row[incCol] ?? '').trim() : '';
          if (incName && incName.length <= VALIDATION_LIMITS.CATEGORY_MAX) {
            registerCategory('income', incName);
          }
        }
        continue;
      }
    }

    // 4. Budget sheet (Monthly Budget vs Actual)
    const budgetHeader = findHeaderRowIndex(rows, [['category'], ['monthly budget', 'budget']]);
    if (lowerSheetName.includes('budget') || budgetHeader) {
      if (budgetHeader) {
        for (let r = budgetHeader.rowIndex + 1; r < rows.length; r++) {
          const row = rows[r] || [];
          const firstCell = String(row[0] ?? '').trim().toLowerCase();
          if (firstCell === 'total' || firstCell.startsWith('total ')) break;
          const catName = String(
            getColValue(row, budgetHeader.colMap, ['category']) ?? ''
          ).trim();
          if (!catName || catName.length > VALIDATION_LIMITS.CATEGORY_MAX) continue;
          const groupName = String(
            getColValue(row, budgetHeader.colMap, ['group']) ?? ''
          ).trim();
          if (groupName) detectedCategoryGroups[catName] = groupName;
          registerCategory('expense', catName);

          const rawBudget = getColValue(row, budgetHeader.colMap, ['monthly budget', 'budget']);
          const budgetVal = parseNumericAmount(rawBudget);
          if (budgetVal !== null && budgetVal >= 0 && Object.keys(detectedBudgets).length < VALIDATION_LIMITS.MAX_BUDGET_KEYS) {
            detectedBudgets[catName] = Math.round(budgetVal * 100) / 100;
          }
        }
        continue;
      }
    }

    // 5. Accounts sheet (Accounts & Balances)
    const accountHeader = findHeaderRowIndex(rows, [['account name', 'account'], ['opening balance', 'balance']]);
    if (lowerSheetName.includes('account') || accountHeader) {
      if (accountHeader) {
        for (let r = accountHeader.rowIndex + 1; r < rows.length; r++) {
          const row = rows[r] || [];
          const firstCell = String(row[0] ?? '').trim().toLowerCase();
          // Stop before TOTAL / Summary by type / bottom notes
          if (
            firstCell === 'total' ||
            firstCell.startsWith('total ') ||
            firstCell.startsWith('summary by type')
          ) {
            break;
          }
          if (isSummaryOrTotalRow(row)) continue;
          const accName = String(
            getColValue(row, accountHeader.colMap, ['account name', 'account', 'name']) ?? ''
          ).trim();
          if (!accName) continue;
          const rawType = getColValue(row, accountHeader.colMap, ['account type', 'type']);
          const rawBal = getColValue(row, accountHeader.colMap, ['opening balance', 'balance']);
          const openingBalance = parseNumericAmount(rawBal) ?? 0;
          registerAccount(accName, parseAccountTypeLabel(rawType, accName), openingBalance, true);
        }
        continue;
      }
    }

    // 6. Waqas Loan sheet (supports both Student Tracker 'Waqas' tab & ExpTracker 'Waqas Loan' tab)
    const loanHeader = findHeaderRowIndex(rows, [
      ['date'],
      ['amount'],
      ['direction', 'entry type', 'loan id', 'what for', 'purpose'],
    ]);
    if (
      lowerSheetName.includes('waqas') ||
      lowerSheetName.includes('loan') ||
      (loanHeader &&
        (getColValue(rows[loanHeader.rowIndex], loanHeader.colMap, [
          'loan id',
          'entry type',
          'direction',
          'what for',
        ]) !== undefined))
    ) {
      if (loanHeader) {
        for (let r = loanHeader.rowIndex + 1; r < rows.length; r++) {
          const row = rows[r] || [];
          if (isSummaryOrTotalRow(row)) continue;
          const date = parseExcelDate(getColValue(row, loanHeader.colMap, ['date']), is1904);
          const amount = parseNumericAmount(getColValue(row, loanHeader.colMap, ['amount']));
          if (!date || amount === null || amount <= 0) continue;

          const rawDirection = String(
            getColValue(row, loanHeader.colMap, ['direction', 'entry type', 'type']) ?? 'lent'
          )
            .trim()
            .toLowerCase();

          // Mapping to stored LoanEntryType:
          // - 'Received (Income)' / 'Received' / 'Repayment / Inflow' -> 'repayment' (green, increases balance)
          // - 'Repaid (Outflow)' / 'Repaid' / 'Lent / Outflow'        -> 'lent' (red, decreases balance)
          const entryType: LoanEntryType =
            rawDirection.includes('outflow') ||
            rawDirection.includes('lent') ||
            rawDirection === 'repaid'
              ? 'lent'
              : rawDirection.includes('received') ||
                  rawDirection.includes('income') ||
                  rawDirection.includes('inflow') ||
                  rawDirection.includes('repay') ||
                  rawDirection.includes('credit')
                ? 'repayment'
                : 'repayment';

          const loanCode = String(getColValue(row, loanHeader.colMap, ['loan id', 'id']) ?? '')
            .trim()
            .slice(0, VALIDATION_LIMITS.CODE_MAX);

          const whatFor = String(
            getColValue(row, loanHeader.colMap, ['what for', 'category / purpose', 'purpose', 'category']) ?? ''
          ).trim();
          const installment = String(
            getColValue(row, loanHeader.colMap, ['installment']) ?? ''
          ).trim();

          const combinedPurpose =
            whatFor && installment
              ? `${whatFor} · ${installment}`
              : whatFor || installment || (entryType === 'repayment' ? 'Partial Repayment' : 'Personal Loan');
          const purpose = combinedPurpose.slice(0, VALIDATION_LIMITS.LOAN_PURPOSE_MAX);

          const description = String(
            getExactOrWordColValue(
              row,
              loanHeader.colMap,
              ['description / notes', 'description', 'notes', 'note'],
              ['description', 'notes', 'note']
            ) ?? ''
          )
            .trim()
            .slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX);

          const rawAccount = String(
            getColValue(row, loanHeader.colMap, ['payment method', 'account', 'method']) ?? ''
          ).trim();
          const paymentMethod =
            rawAccount.slice(0, VALIDATION_LIMITS.PAYMENT_METHOD_MAX) || DIRECT_TO_UNIVERSITY_METHOD;

          if (rawAccount) {
            registerAccount(paymentMethod);
          }
          monthKeySet.add(date.slice(0, 7));

          rawLoans.push({
            rowNumber: r + 1,
            input: {
              loanCode: loanCode || undefined,
              entryType,
              amount: Math.round(amount * 100) / 100,
              purpose,
              date,
              paymentMethod,
              description,
            },
          });
        }
        continue;
      }
    }

    // 7. Transactions sheet (supports Student Tracker & ExpTracker format)
    const txHeader = findHeaderRowIndex(rows, [['date'], ['amount'], ['category', 'type', 'description', 'notes', 'note']]);
    if (txHeader) {
      for (let r = txHeader.rowIndex + 1; r < rows.length; r++) {
        const row = rows[r] || [];
        if (isSummaryOrTotalRow(row)) continue;

        const rawDate = getColValue(row, txHeader.colMap, ['date']);
        const rawAmount = getColValue(row, txHeader.colMap, ['amount']);
        const date = parseExcelDate(rawDate, is1904);
        const amount = parseNumericAmount(rawAmount);

        if (!date || amount === null || amount <= 0) {
          const nonEmptyCount = row.filter((c) => String(c ?? '').trim() !== '').length;
          if (nonEmptyCount >= 3 && !isSummaryOrTotalRow(row)) {
            warnings.push(`Sheet "${sheetName}" row ${r + 1}: skipped (invalid date or amount).`);
          }
          continue;
        }

        const rawType = String(getColValue(row, txHeader.colMap, ['type']) ?? 'expense')
          .trim()
          .toLowerCase();

        const txCode = String(getColValue(row, txHeader.colMap, ['tx id', 'id']) ?? '')
          .trim()
          .slice(0, VALIDATION_LIMITS.CODE_MAX);

        const rawCategory = String(getColValue(row, txHeader.colMap, ['category']) ?? '').trim();

        const rawSub = String(
          getColValue(row, txHeader.colMap, ['subcategory', 'sub-category', 'tag / project', 'tag']) ?? ''
        ).trim();
        const baseSubcategory =
          rawSub === '—' || rawSub === '-'
            ? ''
            : rawSub.slice(0, VALIDATION_LIMITS.SUBCATEGORY_MAX);

        let description = String(
          getExactOrWordColValue(
            row,
            txHeader.colMap,
            ['description / notes', 'description', 'notes', 'note', 'particulars'],
            ['description', 'notes', 'note', 'particulars']
          ) ?? ''
        ).trim();

        const validityDays = parseNumericAmount(
          getColValue(row, txHeader.colMap, ['package validity'])
        );
        const pkgExpires = parseExcelDate(
          getColValue(row, txHeader.colMap, ['package expires']),
          is1904
        );
        if (validityDays && validityDays > 0 && !description.toLowerCase().includes('validity')) {
          const extra = pkgExpires
            ? `[Validity: ${Math.round(validityDays)}d, Expires: ${pkgExpires}]`
            : `[Validity: ${Math.round(validityDays)}d]`;
          description = description ? `${description} ${extra}` : extra;
        }
        description = description.slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX);

        const paymentMethod =
          String(
            getExactOrWordColValue(
              row,
              txHeader.colMap,
              ['payment method', 'account', 'method', 'wallet'],
              ['payment method', 'method', 'wallet']
            ) ?? 'Cash'
          )
            .trim()
            .slice(0, VALIDATION_LIMITS.PAYMENT_METHOD_MAX) || 'Cash';

        const toAccount = String(
          getColValue(row, txHeader.colMap, ['to account']) ?? ''
        )
          .trim()
          .slice(0, VALIDATION_LIMITS.PAYMENT_METHOD_MAX);

        const rawShared = String(getColValue(row, txHeader.colMap, ['shared']) ?? 'yes')
          .trim()
          .toLowerCase();
        const includeInShare = rawShared !== 'no' && rawShared !== 'false' && rawShared !== '0';

        monthKeySet.add(date.slice(0, 7));
        const roundedAmount = Math.round(amount * 100) / 100;

        if (rawType.includes('transfer')) {
          registerAccount(paymentMethod);
          if (toAccount) {
            if (toAccount.toLowerCase() === paymentMethod.toLowerCase()) {
              warnings.push(
                `Sheet "${sheetName}" row ${r + 1}: skipped self-transfer (${paymentMethod} → ${toAccount}).`
              );
              continue;
            }
            registerAccount(toAccount);
            const cleanTxCode = txCode
              ? txCode.replace(/-(OUT|IN)$/i, '').slice(0, VALIDATION_LIMITS.CODE_MAX)
              : '';
            pushParsedEntry(r + 1, {
              txCode: cleanTxCode || undefined,
              includeInShare: false,
              type: 'transfer',
              amount: roundedAmount,
              category: 'Transfer',
              subcategory: formatTransferRouteLabel(paymentMethod, toAccount),
              date,
              paymentMethod,
              transferToAccount: toAccount,
              description: formatTransferDescription(paymentMethod, toAccount, description),
            });
          } else {
            const transferCat = (rawCategory || 'Transfer').slice(0, VALIDATION_LIMITS.CATEGORY_MAX);
            const isInLeg = /-IN$/i.test(txCode) || /^from\s+/i.test(baseSubcategory);
            const legSub = (baseSubcategory || (isInLeg ? 'Transfer In' : 'Transfer Out')).slice(
              0,
              VALIDATION_LIMITS.SUBCATEGORY_MAX
            );
            pushParsedEntry(r + 1, {
              txCode: txCode || undefined,
              includeInShare: false,
              type: isInLeg ? 'income' : 'expense',
              amount: roundedAmount,
              category: transferCat,
              subcategory: legSub,
              date,
              paymentMethod,
              description: description || (isInLeg ? 'Transfer in' : 'Transfer out'),
            });
          }
          continue;
        }

        const type: TransactionType =
          rawType.includes('income') || rawType.includes('inflow') || rawType === 'credit'
            ? 'income'
            : 'expense';

        const category = rawCategory.slice(0, VALIDATION_LIMITS.CATEGORY_MAX) || 'Other';

        registerAccount(paymentMethod);
        registerCategory(type, category, baseSubcategory);

        pushParsedEntry(r + 1, {
          txCode: txCode || undefined,
          includeInShare,
          type,
          amount: roundedAmount,
          category,
          subcategory: baseSubcategory,
          date,
          paymentMethod,
          description,
        });
      }
    }
  }

  // Merge any legacy -OUT / -IN paired transfer rows inside the imported workbook into single Transfer records
  const mergedDropIndices = new Set<number>();
  // Pass A: Explicit -OUT / -IN txCode pairs
  for (let i = 0; i < rawEntries.length; i++) {
    if (mergedDropIndices.has(i)) continue;
    const outRow = rawEntries[i];
    if (outRow.input.type !== 'expense') continue;
    const outMatch = /^(.+)-OUT$/i.exec((outRow.input.txCode || '').trim());
    if (!outMatch) continue;

    const baseCode = outMatch[1].trim();
    const baseLower = baseCode.toLowerCase();
    const outAmt = Math.round(outRow.input.amount * 100);
    const outMethodKey = outRow.input.paymentMethod.trim().toLowerCase();

    const inIdx = rawEntries.findIndex((cand, j) => {
      if (j === i || mergedDropIndices.has(j) || cand.input.type !== 'income') return false;
      const inMatch = /^(.+)-IN$/i.exec((cand.input.txCode || '').trim());
      if (!inMatch || inMatch[1].trim().toLowerCase() !== baseLower) return false;
      return (
        cand.input.date === outRow.input.date &&
        Math.round(cand.input.amount * 100) === outAmt &&
        cand.input.paymentMethod.trim().toLowerCase() !== outMethodKey
      );
    });

    if (inIdx !== -1) {
      const inRow = rawEntries[inIdx];
      const fromAcc = outRow.input.paymentMethod.trim();
      const toAcc = inRow.input.paymentMethod.trim();
      const customNote =
        extractCustomTransferNote(outRow.input.description || '') ||
        extractCustomTransferNote(inRow.input.description || '');
      outRow.input = {
        txCode: baseCode.slice(0, VALIDATION_LIMITS.CODE_MAX),
        includeInShare: false,
        type: 'transfer',
        amount: outRow.input.amount,
        category: 'Transfer',
        subcategory: formatTransferRouteLabel(fromAcc, toAcc),
        date: outRow.input.date,
        paymentMethod: fromAcc,
        transferToAccount: toAcc,
        description: formatTransferDescription(fromAcc, toAcc, customNote),
      };
      mergedDropIndices.add(inIdx);
    }
  }
  // Pass B: Paired Transfer category rows without -OUT/-IN suffixes
  for (let i = 0; i < rawEntries.length; i++) {
    if (mergedDropIndices.has(i)) continue;
    const outRow = rawEntries[i];
    if (
      outRow.input.type !== 'expense' ||
      outRow.input.category.trim().toLowerCase() !== 'transfer'
    ) {
      continue;
    }

    const outAmt = Math.round(outRow.input.amount * 100);
    const outMethodKey = outRow.input.paymentMethod.trim().toLowerCase();
    const toSubMatch = /^to\s+(.+)$/i.exec((outRow.input.subcategory || '').trim());
    const expectedToKey = toSubMatch ? toSubMatch[1].trim().toLowerCase() : '';

    const inIdx = rawEntries.findIndex((cand, j) => {
      if (j === i || mergedDropIndices.has(j) || cand.input.type !== 'income') return false;
      if (cand.input.category.trim().toLowerCase() !== 'transfer') return false;
      if (cand.input.date !== outRow.input.date || Math.round(cand.input.amount * 100) !== outAmt) {
        return false;
      }
      const inMethodKey = cand.input.paymentMethod.trim().toLowerCase();
      if (inMethodKey === outMethodKey) return false;
      if (expectedToKey && inMethodKey === expectedToKey) return true;
      const fromSubMatch = /^from\s+(.+)$/i.exec((cand.input.subcategory || '').trim());
      return Boolean(fromSubMatch && fromSubMatch[1].trim().toLowerCase() === outMethodKey);
    });

    if (inIdx !== -1) {
      const inRow = rawEntries[inIdx];
      const fromAcc = outRow.input.paymentMethod.trim();
      const toAcc = inRow.input.paymentMethod.trim();
      const rawCode = (outRow.input.txCode || inRow.input.txCode || '')
        .trim()
        .replace(/-(OUT|IN)$/i, '');
      const customNote =
        extractCustomTransferNote(outRow.input.description || '') ||
        extractCustomTransferNote(inRow.input.description || '');
      outRow.input = {
        txCode: rawCode ? rawCode.slice(0, VALIDATION_LIMITS.CODE_MAX) : undefined,
        includeInShare: false,
        type: 'transfer',
        amount: outRow.input.amount,
        category: 'Transfer',
        subcategory: formatTransferRouteLabel(fromAcc, toAcc),
        date: outRow.input.date,
        paymentMethod: fromAcc,
        transferToAccount: toAcc,
        description: formatTransferDescription(fromAcc, toAcc, customNote),
      };
      mergedDropIndices.add(inIdx);
    }
  }
  if (mergedDropIndices.size > 0) {
    const compacted = rawEntries.filter((_, idx) => !mergedDropIndices.has(idx));
    rawEntries.length = 0;
    rawEntries.push(...compacted);
  }

  // Two-pass 1-to-1 reconciliation against existing Firestore entries & loans
  // Pass 1 claims exact-date duplicates first; Pass 2 detects existing records
  // whose date was shifted (e.g. remapped to 2026-12 or shifted ±1 day by timezone).
  const usedEntryIds = new Set<string>();
  const stripTransferSuffix = (code: string) =>
    code.trim().replace(/-(OUT|IN)$/i, '').toLowerCase();
  const entryStates: Array<{
    matchStatus: ImportMatchStatus;
    matchedExistingId?: string;
    matchedExistingDate?: string;
    duplicateReason?: string;
  }> = rawEntries.map(() => ({ matchStatus: 'new' }));

  // Pass 1: Exact date matches
  rawEntries.forEach((row, idx) => {
    const inp = row.input;
    const amt = Math.round(inp.amount * 100);
    const normCode = (inp.txCode || '').trim().toLowerCase();
    const normBaseCode = stripTransferSuffix(normCode);
    const normDesc = normalizeTextKey(inp.description || inp.category);

    const exact = existingEntries.find((e) => {
      if (usedEntryIds.has(e.id) || e.date !== inp.date) return false;
      if (normCode && (e.txCode || '').trim().toLowerCase() === normCode) return true;
      if (inp.type === 'transfer') {
        if (normBaseCode && stripTransferSuffix(e.txCode || '') === normBaseCode) {
          return true;
        }
        if (
          e.type === 'transfer' &&
          Math.round(e.amount * 100) === amt &&
          normalizeTextKey(e.paymentMethod) === normalizeTextKey(inp.paymentMethod) &&
          normalizeTextKey(e.transferToAccount || '') ===
            normalizeTextKey(inp.transferToAccount || '')
        ) {
          return true;
        }
        if (
          e.type === 'expense' &&
          e.category.trim().toLowerCase() === 'transfer' &&
          Math.round(e.amount * 100) === amt &&
          normalizeTextKey(e.paymentMethod) === normalizeTextKey(inp.paymentMethod)
        ) {
          return true;
        }
        return false;
      }
      return (
        Math.round(e.amount * 100) === amt &&
        e.type === inp.type &&
        normalizeTextKey(e.description || e.category) === normDesc
      );
    });
    if (exact) {
      usedEntryIds.add(exact.id);
      entryStates[idx] = {
        matchStatus: 'exact_duplicate',
        matchedExistingId: exact.id,
        matchedExistingDate: exact.date,
        duplicateReason:
          normCode && stripTransferSuffix(exact.txCode || '') === normBaseCode
            ? `Matches Tx ID ${inp.txCode}`
            : inp.type === 'transfer'
              ? 'Matches existing transfer route, date & amount'
              : 'Matches existing date, type, amount & notes',
      };
    }
  });

  // Pass 2: Date-mismatched matches for remaining rows
  rawEntries.forEach((row, idx) => {
    if (entryStates[idx].matchStatus !== 'new') return;
    const inp = row.input;
    const amt = Math.round(inp.amount * 100);
    const normCode = (inp.txCode || '').trim().toLowerCase();
    const normBaseCode = stripTransferSuffix(normCode);
    const normCat = normalizeTextKey(inp.category);
    const normDesc = normalizeTextKey(inp.description || '');
    const normMethod = normalizeTextKey(inp.paymentMethod);
    const normTo = normalizeTextKey(inp.transferToAccount || '');

    const isContentMatch = (e: LedgerEntry, requireMethod: boolean) => {
      if (usedEntryIds.has(e.id)) return false;
      if (Math.round(e.amount * 100) !== amt) return false;
      if (inp.type === 'transfer') {
        if (e.type !== 'transfer') return false;
        if (!requireMethod) return true;
        return (
          normalizeTextKey(e.paymentMethod) === normMethod &&
          normalizeTextKey(e.transferToAccount || '') === normTo
        );
      }
      if (e.type !== inp.type) return false;
      if (normalizeTextKey(e.category) !== normCat) return false;
      if (normalizeTextKey(e.description || '') !== normDesc) return false;
      if (requireMethod && normalizeTextKey(e.paymentMethod) !== normMethod) return false;
      return true;
    };

    const match =
      (normCode
        ? existingEntries.find(
            (e) =>
              !usedEntryIds.has(e.id) &&
              stripTransferSuffix(e.txCode || '') === normBaseCode &&
              (e.type === inp.type ||
                (inp.type === 'transfer' &&
                  e.type === 'expense' &&
                  e.category.trim().toLowerCase() === 'transfer')) &&
              Math.round(e.amount * 100) === amt
          )
        : undefined) ||
      existingEntries.find((e) => isContentMatch(e, true) && doesDayMatchWithClamp(e.date, inp.date)) ||
      existingEntries.find((e) => isContentMatch(e, false) && doesDayMatchWithClamp(e.date, inp.date)) ||
      existingEntries.find((e) => isContentMatch(e, true) && daysDiffISO(e.date, inp.date) <= 1) ||
      existingEntries.find((e) => isContentMatch(e, false) && daysDiffISO(e.date, inp.date) <= 1);

    if (match) {
      usedEntryIds.add(match.id);
      entryStates[idx] = {
        matchStatus: 'date_mismatch',
        matchedExistingId: match.id,
        matchedExistingDate: match.date,
        duplicateReason: `Existing entry has date ${match.date} (Excel: ${inp.date})`,
      };
    }
  });

  const entries: ParsedImportEntry[] = rawEntries.map((row, idx) => ({
    rowNumber: row.rowNumber,
    input: row.input,
    isDuplicate: entryStates[idx].matchStatus !== 'new',
    matchStatus: entryStates[idx].matchStatus,
    matchedExistingId: entryStates[idx].matchedExistingId,
    matchedExistingDate: entryStates[idx].matchedExistingDate,
    duplicateReason: entryStates[idx].duplicateReason,
  }));

  const usedLoanIds = new Set<string>();
  const loanStates: Array<{
    matchStatus: ImportMatchStatus;
    matchedExistingId?: string;
    matchedExistingDate?: string;
    duplicateReason?: string;
  }> = rawLoans.map(() => ({ matchStatus: 'new' }));

  // Pass 1: Exact date matches for loans
  rawLoans.forEach((row, idx) => {
    const inp = row.input;
    const amt = Math.round(inp.amount * 100);
    const normCode = (inp.loanCode || '').trim().toLowerCase();
    const normDesc = normalizeTextKey(inp.description || inp.purpose);

    const exact = existingLoans.find((l) => {
      if (usedLoanIds.has(l.id) || l.date !== inp.date) return false;
      if (normCode && (l.loanCode || '').trim().toLowerCase() === normCode) return true;
      return (
        Math.round(l.amount * 100) === amt &&
        l.entryType === inp.entryType &&
        normalizeTextKey(l.description || l.purpose) === normDesc
      );
    });
    if (exact) {
      usedLoanIds.add(exact.id);
      loanStates[idx] = {
        matchStatus: 'exact_duplicate',
        matchedExistingId: exact.id,
        matchedExistingDate: exact.date,
        duplicateReason:
          normCode && (exact.loanCode || '').trim().toLowerCase() === normCode
            ? `Matches Loan ID ${inp.loanCode}`
            : 'Matches existing date, type, amount & notes',
      };
    }
  });

  // Pass 2: Date-mismatched matches for loans
  rawLoans.forEach((row, idx) => {
    if (loanStates[idx].matchStatus !== 'new') return;
    const inp = row.input;
    const amt = Math.round(inp.amount * 100);
    const normCode = (inp.loanCode || '').trim().toLowerCase();
    const normPurpose = normalizeTextKey(inp.purpose);
    const normDesc = normalizeTextKey(inp.description || '');
    const normMethod = normalizeTextKey(inp.paymentMethod);

    const isLoanContentMatch = (l: WaqasLoanEntry, requireMethod: boolean) => {
      if (usedLoanIds.has(l.id)) return false;
      if (Math.round(l.amount * 100) !== amt || l.entryType !== inp.entryType) return false;
      if (normalizeTextKey(l.purpose) !== normPurpose) return false;
      if (normalizeTextKey(l.description || '') !== normDesc) return false;
      if (requireMethod && normalizeTextKey(l.paymentMethod) !== normMethod) return false;
      return true;
    };

    const match =
      (normCode
        ? existingLoans.find(
            (l) =>
              !usedLoanIds.has(l.id) &&
              (l.loanCode || '').trim().toLowerCase() === normCode &&
              l.entryType === inp.entryType &&
              Math.round(l.amount * 100) === amt
          )
        : undefined) ||
      existingLoans.find((l) => isLoanContentMatch(l, true) && doesDayMatchWithClamp(l.date, inp.date)) ||
      existingLoans.find((l) => isLoanContentMatch(l, false) && doesDayMatchWithClamp(l.date, inp.date)) ||
      existingLoans.find((l) => isLoanContentMatch(l, true) && daysDiffISO(l.date, inp.date) <= 1) ||
      existingLoans.find((l) => isLoanContentMatch(l, false) && daysDiffISO(l.date, inp.date) <= 1);

    if (match) {
      usedLoanIds.add(match.id);
      loanStates[idx] = {
        matchStatus: 'date_mismatch',
        matchedExistingId: match.id,
        matchedExistingDate: match.date,
        duplicateReason: `Existing loan has date ${match.date} (Excel: ${inp.date})`,
      };
    }
  });

  const loans: ParsedImportLoan[] = rawLoans.map((row, idx) => ({
    rowNumber: row.rowNumber,
    input: row.input,
    isDuplicate: loanStates[idx].matchStatus !== 'new',
    matchStatus: loanStates[idx].matchStatus,
    matchedExistingId: loanStates[idx].matchedExistingId,
    matchedExistingDate: loanStates[idx].matchedExistingDate,
    duplicateReason: loanStates[idx].duplicateReason,
  }));

  // Opening balance fallback: sum explicit account opening balances if Monthly Summary didn't specify one
  if (explicitSummaryOpening !== null) {
    detectedOpeningBalance = explicitSummaryOpening;
  } else {
    const explicitAccounts = Array.from(accountMap.values()).filter((a) => a.explicitOpeningBalance);
    if (explicitAccounts.length > 0) {
      detectedOpeningBalance =
        Math.round(
          explicitAccounts.reduce((sum, a) => sum + (Number(a.input.openingBalance) || 0), 0) * 100
        ) / 100;
    }
  }

  if (
    entries.length === 0 &&
    loans.length === 0 &&
    accountMap.size === 0 &&
    Object.keys(detectedBudgets).length === 0 &&
    categorySet.size === 0
  ) {
    warnings.push(
      'No recognizable Transactions, Waqas Loan, Budget, or Accounts rows were found. Download excel_import_format.xlsx to see the expected column headers.'
    );
  }

  const detectedMonthKeys =
    monthKeySet.size > 0 ? Array.from(monthKeySet).sort() : [fallbackMonthKey];

  return {
    fileName: file.name,
    entries,
    loans,
    accounts: Array.from(accountMap.values()),
    discoveredCategories: Array.from(categorySet.values()),
    detectedBudgets,
    detectedCategoryGroups,
    detectedOpeningBalance,
    detectedMonthKeys,
    dashboardMonthKey,
    warnings,
  };
}

export function remapDateToMonth(isoDate: string, targetMonthKey: string): string {
  const dayPart = isoDate.slice(8, 10) || '01';
  const [yStr, mStr] = targetMonthKey.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const maxDay = new Date(year, month, 0).getDate();
  const clampedDay = Math.min(Math.max(1, Number(dayPart) || 1), maxDay);
  return `${targetMonthKey}-${pad2(clampedDay)}`;
}
