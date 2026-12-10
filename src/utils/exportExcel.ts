import ExcelJS from 'exceljs';
import {
  computeWaqasLoanLedger,
  extractCustomTransferNote,
  formatTransferDescription,
  formatTransferRouteLabel,
  normalizeUniversityFeeRecord,
  resolveUniversityFeeInstallments,
} from '../services/ledgerService';
import {
  isNonAccountPaymentMethod,
  type AccountSummary,
  type LedgerEntry,
  type MonthlyConfig,
  type ShareScope,
  type UniversityFeeEntry,
  type UniversityFeeSettings,
  type WaqasLoanEntry,
} from '../types';
import { formatMonthLabel, getCurrentMonthKey } from './formatters';
import { DIRECT_TO_UNIVERSITY_METHOD } from './importExcel';

interface ExportMonthlyExcelParams {
  entries: LedgerEntry[];
  loans?: WaqasLoanEntry[];
  accounts?: AccountSummary[];
  monthlyConfig?: MonthlyConfig | null;
  universityFees?: UniversityFeeEntry[];
  universityFeeSettings?: UniversityFeeSettings | null;
  expenseCategoryNames?: string[];
  incomeCategoryNames?: string[];
  monthKey: string;
  ledgerTitle: string;
  scope?: ShareScope;
  fileNameOverride?: string;
}

const PKR_NUM_FMT = '"Rs. "#,##0';
const PCT_NUM_FMT = '0.0%';

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
};

const TOTAL_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'medium', color: { argb: 'FF0F172A' } },
  left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  bottom: { style: 'double', color: { argb: 'FF0F172A' } },
  right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
};

const CATEGORY_GROUP_DEFAULTS: Record<string, string> = {
  'green bus': 'Transport',
  van: 'Transport',
  indrive: 'Transport',
  'other travel': 'Transport',
  'university travel': 'Transport',
  stationery: 'Studies',
  'printing & copies': 'Studies',
  'books & study material': 'Studies',
  'university fee': 'Studies',
  education: 'Studies',
  'internet package': 'Bills',
  'mobile load': 'Bills',
  'rent & utilities': 'Bills',
  'utilities & bills': 'Bills',
  'housing & rent': 'Bills',
  'food & snacks': 'Living',
  'food & dining': 'Living',
  groceries: 'Living',
  'personal care': 'Living',
  shopping: 'Living',
  entertainment: 'Living',
  healthcare: 'Living',
  'family & gifts': 'Other',
  other: 'Other',
};

function inferCategoryGroup(category: string): string {
  const lower = category.trim().toLowerCase();
  if (CATEGORY_GROUP_DEFAULTS[lower]) return CATEGORY_GROUP_DEFAULTS[lower];
  if (lower.includes('bus') || lower.includes('van') || lower.includes('drive') || lower.includes('travel') || lower.includes('fuel')) {
    return 'Transport';
  }
  if (lower.includes('stationery') || lower.includes('book') || lower.includes('print') || lower.includes('fee') || lower.includes('study') || lower.includes('edu')) {
    return 'Studies';
  }
  if (lower.includes('internet') || lower.includes('mobile') || lower.includes('load') || lower.includes('rent') || lower.includes('bill') || lower.includes('util')) {
    return 'Bills';
  }
  if (lower.includes('food') || lower.includes('grocer') || lower.includes('shop') || lower.includes('entertain') || lower.includes('health') || lower.includes('care')) {
    return 'Living';
  }
  return 'Other';
}

function styleHeaderRow(row: ExcelJS.Row, bgArgb = 'FF0F172A') {
  row.height = 25;
  row.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: bgArgb },
    };
    cell.font = {
      name: 'Calibri',
      size: 11,
      bold: true,
      color: { argb: 'FFFFFFFF' },
    };
    cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    cell.border = THIN_BORDER;
  });
}

function applyZebraRow(row: ExcelJS.Row, isEven: boolean) {
  row.height = 22;
  row.eachCell({ includeEmpty: true }, (cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: isEven ? 'FFF8FAFC' : 'FFFFFFFF' },
    };
    cell.font = {
      name: 'Calibri',
      size: 10.5,
      color: { argb: 'FF1E293B' },
    };
    cell.border = THIN_BORDER;
    cell.alignment = { vertical: 'middle' };
  });
}

function styleYellowInputCell(cell: ExcelJS.Cell) {
  cell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFFEF9C3' },
  };
  cell.font = {
    name: 'Calibri',
    size: 10.5,
    bold: true,
    color: { argb: 'FF1D4ED8' },
  };
  cell.border = THIN_BORDER;
}

function autoFitColumns(
  sheet: ExcelJS.Worksheet,
  minWidths: number[],
  skipMergedRows = 2,
  maxWidth = 52
) {
  const colCount = minWidths.length;
  for (let colIdx = 1; colIdx <= colCount; colIdx++) {
    let maxLen = minWidths[colIdx - 1] || 14;
    sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      if (rowNumber <= skipMergedRows) return;
      const cell = row.getCell(colIdx);
      const val = cell.value;
      if (val === null || val === undefined) return;
      let text = '';
      if (typeof val === 'number') {
        text = `Rs. ${Math.round(val).toLocaleString('en-US')}`;
      } else if (typeof val === 'object' && 'richText' in val) {
        text = val.richText.map((r) => r.text).join('');
      } else {
        text = String(val);
      }
      if (text.length + 5 > maxLen) {
        maxLen = text.length + 5;
      }
    });
    sheet.getColumn(colIdx).width = Math.min(maxWidth, Math.max(minWidths[colIdx - 1], maxLen));
  }
}

function addBanner(
  sheet: ExcelJS.Worksheet,
  lastColLetter: string,
  title: string,
  subtitle: string
) {
  sheet.mergeCells(`A1:${lastColLetter}1`);
  const titleCell = sheet.getCell('A1');
  titleCell.value = title;
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  titleCell.font = { name: 'Calibri', size: 15, bold: true, color: { argb: 'FFFFFFFF' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  sheet.getRow(1).height = 34;

  sheet.mergeCells(`A2:${lastColLetter}2`);
  const subCell = sheet.getCell('A2');
  subCell.value = subtitle;
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0D9488' } };
  subCell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FFFFFFFF' } };
  subCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  sheet.getRow(2).height = 24;

  sheet.addRow([]);
}

interface ExportTxRow {
  date: string;
  typeLabel: 'Income' | 'Expense' | 'Transfer';
  category: string;
  account: string;
  amount: number;
  toAccount: string;
  note: string;
  tagProject: string;
  packageValidity: number | '';
  packageExpires: string;
}

function extractValidityMetadata(rawDesc: string): {
  cleanNote: string;
  validityDays: number | '';
  expiresOn: string;
} {
  let cleanNote = rawDesc || '';
  let validityDays: number | '' = '';
  let expiresOn = '';
  const match = cleanNote.match(/\[Validity:\s*(\d+)d(?:,\s*Expires:\s*(\d{4}-\d{2}-\d{2}))?\]/i);
  if (match) {
    validityDays = Number(match[1]);
    expiresOn = match[2] || '';
    cleanNote = cleanNote.replace(match[0], '').trim();
  }
  return { cleanNote, validityDays, expiresOn };
}

function buildExportTransactions(monthEntries: LedgerEntry[]): {
  rows: ExportTxRow[];
  transfersInByAcc: Map<string, number>;
  transfersOutByAcc: Map<string, number>;
  incomeByAcc: Map<string, number>;
  expenseByAcc: Map<string, number>;
  totalIncome: number;
  totalExpense: number;
} {
  const sorted = [...monthEntries].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const pairedIncomeIds = new Set<string>();
  const rows: ExportTxRow[] = [];

  const transfersInByAcc = new Map<string, number>();
  const transfersOutByAcc = new Map<string, number>();
  const incomeByAcc = new Map<string, number>();
  const expenseByAcc = new Map<string, number>();
  let totalIncome = 0;
  let totalExpense = 0;

  for (let i = 0; i < sorted.length; i++) {
    const entry = sorted[i];
    if (pairedIncomeIds.has(entry.id)) continue;

    const { cleanNote, validityDays, expiresOn } = extractValidityMetadata(entry.description || '');
    const sub = (entry.subcategory || '').trim();
    const isTransferCat = entry.category.trim().toLowerCase() === 'transfer';

    if (entry.type === 'transfer') {
      const targetAcc = (entry.transferToAccount || '').trim();
      const fromKey = entry.paymentMethod.trim().toLowerCase();
      transfersOutByAcc.set(fromKey, (transfersOutByAcc.get(fromKey) || 0) + entry.amount);
      if (targetAcc) {
        const toKey = targetAcc.toLowerCase();
        transfersInByAcc.set(toKey, (transfersInByAcc.get(toKey) || 0) + entry.amount);
      }
      rows.push({
        date: entry.date,
        typeLabel: 'Transfer',
        category: 'Transfer',
        account: entry.paymentMethod,
        amount: entry.amount,
        toAccount: targetAcc,
        note: formatTransferDescription(
          entry.paymentMethod,
          targetAcc || 'Account',
          extractCustomTransferNote(cleanNote)
        ),
        tagProject: sub || formatTransferRouteLabel(entry.paymentMethod, targetAcc),
        packageValidity: '',
        packageExpires: '',
      });
      continue;
    }

    if (isTransferCat && entry.type === 'expense') {
      const toMatch = sub.match(/^to\s+(.+)$/i);
      const targetAcc = toMatch ? toMatch[1].trim() : '';
      // Look for matching paired income leg
      const pair = targetAcc
        ? sorted.find(
            (cand) =>
              !pairedIncomeIds.has(cand.id) &&
              cand.id !== entry.id &&
              cand.type === 'income' &&
              cand.category.trim().toLowerCase() === 'transfer' &&
              cand.date === entry.date &&
              Math.round(cand.amount * 100) === Math.round(entry.amount * 100) &&
              cand.paymentMethod.trim().toLowerCase() === targetAcc.toLowerCase()
          )
        : undefined;

      if (pair) {
        pairedIncomeIds.add(pair.id);
      }

      const cleanedTransferNote = cleanNote
        .replace(/\s*\(Transfer\s*→\s*[^)]+\)$/i, '')
        .replace(/^Transfer to .+$/i, '')
        .trim();

      const fromKey = entry.paymentMethod.trim().toLowerCase();
      transfersOutByAcc.set(fromKey, (transfersOutByAcc.get(fromKey) || 0) + entry.amount);
      if (targetAcc) {
        const toKey = targetAcc.toLowerCase();
        transfersInByAcc.set(toKey, (transfersInByAcc.get(toKey) || 0) + entry.amount);
      }

      rows.push({
        date: entry.date,
        typeLabel: 'Transfer',
        category: 'Transfer',
        account: entry.paymentMethod,
        amount: entry.amount,
        toAccount: targetAcc,
        note: cleanedTransferNote || (targetAcc ? `Transfer to ${targetAcc}` : 'Transfer out'),
        tagProject: sub === 'Transfer Out' || toMatch ? '' : sub,
        packageValidity: '',
        packageExpires: '',
      });
      continue;
    }

    if (isTransferCat && entry.type === 'income') {
      const fromMatch = sub.match(/^from\s+(.+)$/i);
      const sourceAcc = fromMatch ? fromMatch[1].trim() : '';
      const toKey = entry.paymentMethod.trim().toLowerCase();
      transfersInByAcc.set(toKey, (transfersInByAcc.get(toKey) || 0) + entry.amount);

      rows.push({
        date: entry.date,
        typeLabel: 'Transfer',
        category: 'Transfer',
        account: sourceAcc || entry.paymentMethod,
        amount: entry.amount,
        toAccount: sourceAcc ? entry.paymentMethod : '',
        note: cleanNote,
        tagProject: '',
        packageValidity: '',
        packageExpires: '',
      });
      continue;
    }

    const accKey = entry.paymentMethod.trim().toLowerCase();
    const skipAccountBucket = isNonAccountPaymentMethod(entry.paymentMethod);
    if (entry.type === 'income') {
      totalIncome += entry.amount;
      if (!skipAccountBucket) {
        incomeByAcc.set(accKey, (incomeByAcc.get(accKey) || 0) + entry.amount);
      }
    } else {
      totalExpense += entry.amount;
      if (!skipAccountBucket) {
        expenseByAcc.set(accKey, (expenseByAcc.get(accKey) || 0) + entry.amount);
      }
    }

    rows.push({
      date: entry.date,
      typeLabel: entry.type === 'income' ? 'Income' : 'Expense',
      category: entry.category,
      account: entry.paymentMethod,
      amount: entry.amount,
      toAccount: '',
      note: cleanNote,
      tagProject: sub === '—' ? '' : sub,
      packageValidity: validityDays,
      packageExpires: expiresOn,
    });
  }

  return {
    rows,
    transfersInByAcc,
    transfersOutByAcc,
    incomeByAcc,
    expenseByAcc,
    totalIncome,
    totalExpense,
  };
}

function splitLoanPurpose(purpose: string): { whatFor: string; installment: string } {
  const parts = purpose.split('·').map((s) => s.trim());
  if (parts.length >= 2) {
    return { whatFor: parts[0], installment: parts.slice(1).join(' · ') };
  }
  return { whatFor: purpose, installment: '' };
}

export async function exportMonthlyExcel({
  entries,
  loans = [],
  accounts = [],
  monthlyConfig = null,
  universityFees = [],
  universityFeeSettings = null,
  expenseCategoryNames = [],
  incomeCategoryNames = [],
  monthKey,
  ledgerTitle,
  scope = 'combined',
  fileNameOverride,
}: ExportMonthlyExcelParams): Promise<void> {
  const monthEntries = [...entries]
    .filter((e) => e.monthKey === monthKey)
    .sort((a, b) => a.date.localeCompare(b.date));

  const txStats = buildExportTransactions(monthEntries);
  const openingBalance = monthlyConfig?.openingBalance || 0;
  const categoryBudgets = monthlyConfig?.categoryBudgets || {};
  const netCashFlow = txStats.totalIncome - txStats.totalExpense;
  const closingBalance = openingBalance + netCashFlow;

  const loanLedger = computeWaqasLoanLedger(loans);
  const monthLabel = formatMonthLabel(monthKey);
  const exportedStamp = new Date().toLocaleString('en-PK', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'ExpTracker';
  workbook.created = new Date();

  const includeTxSheets = scope === 'transactions' || scope === 'combined';
  const includeLoanSheet = scope === 'loan' || scope === 'combined';

  // Aggregate Waqas stats for Dashboard & Waqas sheet
  let waqasFee = 0;
  let waqasLiving = 0;
  let waqasOther = 0;
  let waqasLivingThisMonth = 0;
  for (const l of loans) {
    if (l.entryType !== 'repayment') continue;
    const p = l.purpose.toLowerCase();
    if (p.includes('fee')) {
      waqasFee += l.amount;
    } else if (p.includes('living')) {
      waqasLiving += l.amount;
      if (l.date.startsWith(monthKey)) waqasLivingThisMonth += l.amount;
    } else {
      waqasOther += l.amount;
      if (l.date.startsWith(monthKey)) waqasLivingThisMonth += l.amount;
    }
  }

  // =========================================================================
  // SHEET 1: How to use
  // =========================================================================
  if (includeTxSheets) {
    const howSheet = workbook.addWorksheet('How to use', {
      views: [{ showGridLines: true }],
    });
    addBanner(
      howSheet,
      'B',
      `Student Expense & Loan Tracker — ${monthLabel}`,
      `${ledgerTitle}   ·   Currency: PKR (Rs.)   ·   Exported: ${exportedStamp}`
    );

    const howHeader = howSheet.addRow(['Step / Rule', 'Details']);
    styleHeaderRow(howHeader, 'FF0F172A');

    const guideLines = [
      ['1. Accounts tab', 'Type each account\'s Opening Balance (yellow cells) — Wallet, EasyPaisa, Upaisa, Bank, etc.'],
      ['2. Transactions tab', 'One row per payment. Pick Type (Income / Expense / Transfer), Category, and Account. Amounts are always positive numbers.'],
      ['3. Travel & Studies', 'Use Green Bus / Van / InDrive / Other Travel for commute; Stationery, Printing & Copies, Books & Study Material for studies.'],
      ['4. Internet packages', 'Use category "Internet Package" and fill "Package Validity (days)" (e.g. 30).'],
      ['5. Moving money (Transfer)', 'Type = Transfer and fill "To Account (transfers only)" when moving money between your own accounts (e.g. Wallet to Upaisa).'],
      ['6. Waqas tab', 'Add a Received row when Waqas pays for you (fee installment, living expenses, other). Leave Account blank if he paid the university directly. Add Repaid when paying him back.'],
      ['7. Budget tab', 'Set monthly budget limits per category in the yellow cells.'],
      ['8. Re-importing', 'You can import this exported .xlsx file directly back into ExpTracker via Settings -> Excel Backup & Import.'],
      ['Colour legend', 'Blue text on yellow = input cells you type in · Black text on white = calculated totals/formulas.'],
    ];

    guideLines.forEach(([step, detail], idx) => {
      const r = howSheet.addRow([step, detail]);
      applyZebraRow(r, idx % 2 === 1);
      r.getCell(1).font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF0F172A' } };
      r.getCell(1).alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      r.getCell(2).alignment = { vertical: 'middle', horizontal: 'left', wrapText: true, indent: 1 };
    });
    autoFitColumns(howSheet, [28, 86], 2, 92);
  }

  // =========================================================================
  // SHEET 2: Dashboard
  // =========================================================================
  if (includeTxSheets) {
    const dashSheet = workbook.addWorksheet('Dashboard', {
      views: [{ showGridLines: true }],
    });

    addBanner(
      dashSheet,
      'F',
      `Student Expense & Loan Dashboard — ${monthLabel}`,
      `${ledgerTitle}   ·   Period: ${monthLabel} (${monthKey})   ·   Currency: PKR (Rs.)`
    );

    const mRow = dashSheet.addRow(['Month to view (type any date in that month)', `${monthKey}-01`, '', '', '', '']);
    applyZebraRow(mRow, false);
    mRow.getCell(1).font = { name: 'Calibri', size: 10.5, bold: true };
    styleYellowInputCell(mRow.getCell(2));

    const lastDate =
      txStats.rows.length > 0 ? txStats.rows[txStats.rows.length - 1].date : 'None logged';
    const lastRow = dashSheet.addRow(['Last entry date this month', lastDate, '', '', '', '']);
    applyZebraRow(lastRow, true);
    lastRow.getCell(1).font = { name: 'Calibri', size: 10.5, bold: true };

    dashSheet.addRow([]);

    // Compute group & category totals for Dashboard
    const actualByCat = new Map<string, { amount: number; count: number }>();
    const groupSpent = new Map<string, number>();
    const groupBudget = new Map<string, number>();
    const allGroups = ['Transport', 'Studies', 'Bills', 'Living', 'Other'];
    for (const g of allGroups) {
      groupSpent.set(g, 0);
      groupBudget.set(g, 0);
    }

    for (const row of txStats.rows) {
      if (row.typeLabel !== 'Expense') continue;
      const prev = actualByCat.get(row.category) || { amount: 0, count: 0 };
      prev.amount += row.amount;
      prev.count += 1;
      actualByCat.set(row.category, prev);

      const grp = inferCategoryGroup(row.category);
      groupSpent.set(grp, (groupSpent.get(grp) || 0) + row.amount);
    }

    let totalBudgetSum = 0;
    for (const [cat, val] of Object.entries(categoryBudgets)) {
      if (!Number.isFinite(val) || val <= 0) continue;
      totalBudgetSum += val;
      const grp = inferCategoryGroup(cat);
      groupBudget.set(grp, (groupBudget.get(grp) || 0) + val);
    }

    const totalAccountsBalance = accounts.reduce((s, a) => s + a.currentBalance, 0);

    // Side-by-side KPI Header
    const kpiHead = dashSheet.addRow([
      'THIS MONTH',
      'Amount (PKR)',
      'Notes',
      '',
      includeLoanSheet ? 'WAQAS AHMAD LOAN' : 'LEDGER SUMMARY',
      'Amount / Value',
    ]);
    styleHeaderRow(kpiHead, 'FF0F172A');
    kpiHead.getCell(2).alignment = { vertical: 'middle', horizontal: 'right' };
    kpiHead.getCell(6).alignment = { vertical: 'middle', horizontal: 'right' };

    const leftKpis: Array<[string, number, string]> = [
      ['Opening Balance', Math.round(openingBalance), `Starting balance for ${monthLabel}`],
      ['Income (home visit money etc.)', Math.round(txStats.totalIncome), 'Excludes internal transfers & Waqas'],
      ['From Waqas for living / other', Math.round(waqasLivingThisMonth), 'Living & other support this month'],
      ['Total money in', Math.round(txStats.totalIncome + waqasLivingThisMonth), 'Income + Waqas living'],
      ['Expenses', Math.round(txStats.totalExpense), 'Total spending (transfers excluded)'],
      ['Money in minus expenses', Math.round(netCashFlow), 'Monthly cash surplus / deficit'],
      ['Total monthly budget', Math.round(totalBudgetSum), 'Set limits on the Budget tab'],
      ['Budget left', Math.round(totalBudgetSum - txStats.totalExpense), 'Remaining monthly budget'],
      ['Closing Balance', Math.round(closingBalance), 'Opening Balance + Net Cash Flow'],
    ];

    const rightKpis: Array<[string, number | string, boolean]> = includeLoanSheet
      ? [
          ['Total received from Waqas', Math.round(loanLedger.totalReceived), true],
          ['   for university fee', Math.round(waqasFee), true],
          ['   for living / other', Math.round(waqasLiving + waqasOther), true],
          ['Paid back so far', Math.round(loanLedger.totalOutflow), true],
          ['Still left to pay', Math.round(loanLedger.outstandingBalance), true],
          [
            '% paid back',
            loanLedger.totalReceived > 0 ? loanLedger.totalOutflow / loanLedger.totalReceived : 0,
            false,
          ],
          ['Net worth (all accounts)', Math.round(totalAccountsBalance), true],
          ['Total transactions', txStats.rows.length, false],
          ['Loan entries', loans.length, false],
        ]
      : [
          ['Net worth (all accounts)', Math.round(totalAccountsBalance), true],
          ['Total transactions', txStats.rows.length, false],
        ];

    const maxKpiRows = Math.max(leftKpis.length, rightKpis.length);
    for (let i = 0; i < maxKpiRows; i++) {
      const l = leftKpis[i];
      const r = rightKpis[i];
      const row = dashSheet.addRow([
        l ? l[0] : '',
        l ? l[1] : '',
        l ? l[2] : '',
        '',
        r ? r[0] : '',
        r ? r[1] : '',
      ]);
      applyZebraRow(row, i % 2 === 1);
      if (l) {
        row.getCell(1).font = { name: 'Calibri', size: 10.5, bold: true };
        row.getCell(2).numFmt = PKR_NUM_FMT;
        row.getCell(2).alignment = { vertical: 'middle', horizontal: 'right' };
        row.getCell(2).font = { name: 'Calibri', size: 10.5, bold: true };
        row.getCell(3).font = { name: 'Calibri', size: 9.5, color: { argb: 'FF64748B' } };
      }
      if (r) {
        row.getCell(5).font = { name: 'Calibri', size: 10.5, bold: true };
        row.getCell(6).alignment = { vertical: 'middle', horizontal: 'right' };
        row.getCell(6).font = { name: 'Calibri', size: 10.5, bold: true };
        if (typeof r[1] === 'number') {
          if (r[0].startsWith('%')) {
            row.getCell(6).numFmt = PCT_NUM_FMT;
          } else if (r[2]) {
            row.getCell(6).numFmt = PKR_NUM_FMT;
          } else {
            row.getCell(6).numFmt = '#,##0';
          }
        }
      }
    }

    dashSheet.addRow([]);

    // SPENDING BY GROUP
    const grpTitle = dashSheet.addRow(['SPENDING BY GROUP', '', '', '', '', '']);
    grpTitle.getCell(1).font = { name: 'Calibri', size: 12, bold: true, color: { argb: 'FF0F172A' } };

    const grpHead = dashSheet.addRow(['Group', 'Spent (PKR)', 'Budget (PKR)', '% of spending', '', '']);
    styleHeaderRow(grpHead, 'FF0D9488');
    [2, 3, 4].forEach((c) => {
      grpHead.getCell(c).alignment = { vertical: 'middle', horizontal: 'right' };
    });

    allGroups.forEach((grp, idx) => {
      const spent = groupSpent.get(grp) || 0;
      const bdg = groupBudget.get(grp) || 0;
      const pct = txStats.totalExpense > 0 ? spent / txStats.totalExpense : 0;
      const r = dashSheet.addRow([grp, Math.round(spent), Math.round(bdg), pct, '', '']);
      applyZebraRow(r, idx % 2 === 1);
      r.getCell(2).numFmt = PKR_NUM_FMT;
      r.getCell(3).numFmt = PKR_NUM_FMT;
      r.getCell(4).numFmt = PCT_NUM_FMT;
      [2, 3, 4].forEach((c) => {
        r.getCell(c).alignment = { vertical: 'middle', horizontal: 'right' };
      });
    });

    const grpTotal = dashSheet.addRow([
      'TOTAL',
      Math.round(txStats.totalExpense),
      Math.round(totalBudgetSum),
      txStats.totalExpense > 0 ? 1 : 0,
      '',
      '',
    ]);
    grpTotal.eachCell((cell, colNum) => {
      if (colNum <= 4) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
        cell.border = TOTAL_BORDER;
        cell.font = { name: 'Calibri', size: 10.5, bold: true };
      }
    });
    grpTotal.getCell(2).numFmt = PKR_NUM_FMT;
    grpTotal.getCell(3).numFmt = PKR_NUM_FMT;
    grpTotal.getCell(4).numFmt = PCT_NUM_FMT;
    [2, 3, 4].forEach((c) => {
      grpTotal.getCell(c).alignment = { vertical: 'middle', horizontal: 'right' };
    });

    dashSheet.addRow([]);

    // TRAVEL TO UNIVERSITY / HOME
    const travelTitle = dashSheet.addRow(['TRAVEL TO UNIVERSITY / Home', '', '', '', '', '']);
    travelTitle.getCell(1).font = { name: 'Calibri', size: 12, bold: true, color: { argb: 'FF0F172A' } };

    const travelHead = dashSheet.addRow(['Mode', 'Trips / payments', 'Total spent', 'Average each', '', '']);
    styleHeaderRow(travelHead, 'FF0F172A');
    [2, 3, 4].forEach((c) => {
      travelHead.getCell(c).alignment = { vertical: 'middle', horizontal: 'right' };
    });

    const travelModes = ['Green Bus', 'Van', 'InDrive', 'Other Travel'];
    let travelCountSum = 0;
    let travelAmountSum = 0;
    travelModes.forEach((mode, idx) => {
      const info = actualByCat.get(mode) || { amount: 0, count: 0 };
      travelCountSum += info.count;
      travelAmountSum += info.amount;
      const avg = info.count > 0 ? info.amount / info.count : 0;
      const r = dashSheet.addRow([mode, info.count, Math.round(info.amount), Math.round(avg), '', '']);
      applyZebraRow(r, idx % 2 === 1);
      r.getCell(2).numFmt = '#,##0';
      r.getCell(3).numFmt = PKR_NUM_FMT;
      r.getCell(4).numFmt = PKR_NUM_FMT;
      [2, 3, 4].forEach((c) => {
        r.getCell(c).alignment = { vertical: 'middle', horizontal: 'right' };
      });
    });

    const travelTot = dashSheet.addRow([
      'TOTAL TRAVEL',
      travelCountSum,
      Math.round(travelAmountSum),
      travelCountSum > 0 ? Math.round(travelAmountSum / travelCountSum) : 0,
      '',
      '',
    ]);
    travelTot.eachCell((cell, colNum) => {
      if (colNum <= 4) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
        cell.border = TOTAL_BORDER;
        cell.font = { name: 'Calibri', size: 10.5, bold: true };
      }
    });
    travelTot.getCell(2).numFmt = '#,##0';
    travelTot.getCell(3).numFmt = PKR_NUM_FMT;
    travelTot.getCell(4).numFmt = PKR_NUM_FMT;
    [2, 3, 4].forEach((c) => {
      travelTot.getCell(c).alignment = { vertical: 'middle', horizontal: 'right' };
    });

    dashSheet.addRow([]);

    // TOP 5 CATEGORIES THIS MONTH
    const topTitle = dashSheet.addRow(['TOP 5 CATEGORIES THIS MONTH', '', '', '', '', '']);
    topTitle.getCell(1).font = { name: 'Calibri', size: 12, bold: true, color: { argb: 'FF0F172A' } };
    const topHead = dashSheet.addRow(['#', 'Category', 'Spent (PKR)', '% of spending', '', '']);
    styleHeaderRow(topHead, 'FF0F172A');
    [3, 4].forEach((c) => {
      topHead.getCell(c).alignment = { vertical: 'middle', horizontal: 'right' };
    });

    const topCats = Array.from(actualByCat.entries())
      .sort((a, b) => b[1].amount - a[1].amount)
      .slice(0, 5);

    for (let i = 0; i < 5; i++) {
      const item = topCats[i];
      const r = dashSheet.addRow([
        i + 1,
        item ? item[0] : '',
        item ? Math.round(item[1].amount) : '',
        item && txStats.totalExpense > 0 ? item[1].amount / txStats.totalExpense : '',
        '',
        '',
      ]);
      applyZebraRow(r, i % 2 === 1);
      if (item) {
        r.getCell(3).numFmt = PKR_NUM_FMT;
        r.getCell(4).numFmt = PCT_NUM_FMT;
      }
      r.getCell(3).alignment = { vertical: 'middle', horizontal: 'right' };
      r.getCell(4).alignment = { vertical: 'middle', horizontal: 'right' };
    }

    autoFitColumns(dashSheet, [34, 18, 30, 14, 28, 20], 2, 48);
  }

  // =========================================================================
  // SHEET 3: Transactions (Student Tracker column layout)
  // =========================================================================
  if (includeTxSheets) {
    const txSheet = workbook.addWorksheet('Transactions', {
      views: [{ state: 'frozen', ySplit: 4, showGridLines: true }],
    });

    addBanner(
      txSheet,
      'J',
      `Transactions — ${monthLabel}`,
      `${ledgerTitle}   ·   ${txStats.rows.length} Entries   ·   Currency: PKR (Rs.)   ·   Exported: ${exportedStamp}`
    );

    const txHeaderRow = txSheet.addRow([
      'Date',
      'Type',
      'Category',
      'Account',
      'Amount (PKR)',
      'To Account (transfers only)',
      'Note',
      'Tag / Project',
      'Package Validity (days)',
      'Package Expires',
    ]);
    styleHeaderRow(txHeaderRow, 'FF0F172A');
    txHeaderRow.getCell(5).alignment = { vertical: 'middle', horizontal: 'right' };
    txHeaderRow.getCell(9).alignment = { vertical: 'middle', horizontal: 'right' };

    const headerRowNum = txHeaderRow.number;

    txStats.rows.forEach((item, idx) => {
      const r = txSheet.addRow([
        item.date,
        item.typeLabel,
        item.category,
        item.account,
        Math.round(item.amount),
        item.toAccount,
        item.note,
        item.tagProject,
        item.packageValidity,
        item.packageExpires,
      ]);
      applyZebraRow(r, idx % 2 === 1);
      [1, 2, 3, 4, 6, 7, 8, 10].forEach((c) => {
        r.getCell(c).alignment = {
          vertical: 'middle',
          horizontal: 'left',
          wrapText: c === 7,
          indent: 1,
        };
      });
      r.getCell(2).font = {
        name: 'Calibri',
        size: 10.5,
        bold: true,
        color: {
          argb:
            item.typeLabel === 'Income'
              ? 'FF047857'
              : item.typeLabel === 'Transfer'
                ? 'FF0284C7'
                : 'FFBE123C',
        },
      };
      r.getCell(5).alignment = { vertical: 'middle', horizontal: 'right' };
      r.getCell(5).numFmt = PKR_NUM_FMT;
      r.getCell(5).font = {
        name: 'Calibri',
        size: 10.5,
        bold: true,
        color: { argb: item.typeLabel === 'Income' ? 'FF047857' : 'FF0F172A' },
      };
      r.getCell(9).alignment = { vertical: 'middle', horizontal: 'right' };
    });

    const lastDataRow = Math.max(headerRowNum, headerRowNum + txStats.rows.length);
    txSheet.autoFilter = {
      from: { row: headerRowNum, column: 1 },
      to: { row: lastDataRow, column: 10 },
    };

    txSheet.addRow([]);

    const addTxTotalRow = (label: string, amount: number, colorArgb: string, isFinal = false) => {
      const row = txSheet.addRow(['', '', '', label, Math.round(amount), '', '', '', '', '']);
      row.height = 24;
      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        if (colNumber >= 4 && colNumber <= 5) {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: isFinal ? 'FFF1F5F9' : 'FFFFFFFF' },
          };
          cell.border = isFinal ? TOTAL_BORDER : THIN_BORDER;
        }
      });
      row.getCell(4).font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0F172A' } };
      row.getCell(4).alignment = { vertical: 'middle', horizontal: 'right' };
      row.getCell(5).font = { name: 'Calibri', size: 11, bold: true, color: { argb: colorArgb } };
      row.getCell(5).alignment = { vertical: 'middle', horizontal: 'right' };
      row.getCell(5).numFmt = PKR_NUM_FMT;
    };

    addTxTotalRow('Total Income', txStats.totalIncome, 'FF047857', false);
    addTxTotalRow('Total Expense', txStats.totalExpense, 'FFBE123C', false);
    addTxTotalRow('Net Cash Flow', netCashFlow, netCashFlow >= 0 ? 'FF0F766E' : 'FFBE123C', true);

    autoFitColumns(txSheet, [14, 12, 22, 22, 16, 22, 34, 20, 18, 16], 3, 52);
  }

  // =========================================================================
  // SHEET 4: Waqas (Loan Record - Waqas Ahmad)
  // =========================================================================
  if (includeLoanSheet) {
    const loanSheet = workbook.addWorksheet('Waqas', {
      views: [{ state: 'frozen', ySplit: 14, showGridLines: true }],
    });

    addBanner(
      loanSheet,
      'H',
      'Loan Record - Waqas Ahmad',
      `${ledgerTitle}   ·   ${loanLedger.rowsChronological.length} Loan Entries   ·   Currency: PKR (Rs.)   ·   Exported: ${exportedStamp}`
    );

    const intro1 = loanSheet.addRow([
      "Add a 'Received' row every time Waqas pays money for you (fee installment, living expenses, anything else). Add a 'Repaid' row every time you pay him back.",
    ]);
    loanSheet.mergeCells(`A${intro1.number}:H${intro1.number}`);
    intro1.getCell(1).font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };

    const intro2 = loanSheet.addRow([
      'If the money came into one of your accounts (e.g. cash for expenses into Wallet) fill the Account column. If he paid the university directly, leave Account blank.',
    ]);
    loanSheet.mergeCells(`A${intro2.number}:H${intro2.number}`);
    intro2.getCell(1).font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };

    const loanSummaryRows: Array<[string, number, boolean]> = [
      ['Total received from Waqas', Math.round(loanLedger.totalReceived), true],
      ['   of which university fee', Math.round(waqasFee), true],
      ['   of which living expenses', Math.round(waqasLiving), true],
      ['   of which other', Math.round(waqasOther), true],
      ['Paid back to Waqas so far', Math.round(loanLedger.totalOutflow), true],
      ['Still left to pay Waqas', Math.round(loanLedger.outstandingBalance), true],
      [
        '% paid back',
        loanLedger.totalReceived > 0 ? loanLedger.totalOutflow / loanLedger.totalReceived : 0,
        false,
      ],
    ];

    loanSummaryRows.forEach(([label, val, isCurr], idx) => {
      const r = loanSheet.addRow([label, val, '', '', '', '', '', '']);
      applyZebraRow(r, idx % 2 === 1);
      r.getCell(1).font = { name: 'Calibri', size: 10.5, bold: !label.startsWith('   ') };
      r.getCell(2).alignment = { vertical: 'middle', horizontal: 'right' };
      r.getCell(2).numFmt = isCurr ? PKR_NUM_FMT : PCT_NUM_FMT;
      r.getCell(2).font = { name: 'Calibri', size: 10.5, bold: true };
    });

    loanSheet.addRow([]);

    const loanHeader = loanSheet.addRow([
      'Date',
      'Direction',
      'Amount (PKR)',
      'What for',
      'Installment (fee only)',
      'Account (optional)',
      'Note',
      'Outstanding after this entry',
    ]);
    styleHeaderRow(loanHeader, 'FF0F172A');
    loanHeader.getCell(3).alignment = { vertical: 'middle', horizontal: 'right' };
    loanHeader.getCell(8).alignment = { vertical: 'middle', horizontal: 'right' };

    const loanHeaderNum = loanHeader.number;

    loanLedger.rowsChronological.forEach((rowItem, idx) => {
      const { whatFor, installment } = splitLoanPurpose(rowItem.purpose);
      const accountCol =
        rowItem.paymentMethod.trim().toLowerCase() === DIRECT_TO_UNIVERSITY_METHOD.toLowerCase()
          ? ''
          : rowItem.paymentMethod;
      const directionLabel = rowItem.entryType === 'repayment' ? 'Received (Income)' : 'Repaid (Outflow)';

      const r = loanSheet.addRow([
        rowItem.date,
        directionLabel,
        Math.round(rowItem.amount),
        whatFor,
        installment,
        accountCol,
        rowItem.description || '',
        Math.round(rowItem.runningBalance),
      ]);
      applyZebraRow(r, idx % 2 === 1);
      [1, 2, 4, 5, 6, 7].forEach((c) => {
        r.getCell(c).alignment = {
          vertical: 'middle',
          horizontal: 'left',
          wrapText: c === 7,
          indent: 1,
        };
      });
      r.getCell(2).font = {
        name: 'Calibri',
        size: 10.5,
        bold: true,
        color: { argb: rowItem.entryType === 'repayment' ? 'FF047857' : 'FFBE123C' },
      };
      r.getCell(3).alignment = { vertical: 'middle', horizontal: 'right' };
      r.getCell(3).numFmt = PKR_NUM_FMT;
      r.getCell(3).font = { name: 'Calibri', size: 10.5, bold: true };
      r.getCell(8).alignment = { vertical: 'middle', horizontal: 'right' };
      r.getCell(8).numFmt = PKR_NUM_FMT;
      r.getCell(8).font = { name: 'Calibri', size: 10.5, bold: true };
    });

    const lastLoanRow = Math.max(loanHeaderNum, loanHeaderNum + loanLedger.rowsChronological.length);
    loanSheet.autoFilter = {
      from: { row: loanHeaderNum, column: 1 },
      to: { row: lastLoanRow, column: 8 },
    };

    autoFitColumns(loanSheet, [14, 14, 16, 20, 22, 20, 40, 24], 5, 56);
  }

  // =========================================================================
  // SHEET 5: Budget (Monthly Budget vs Actual)
  // =========================================================================
  if (includeTxSheets) {
    const budgetSheet = workbook.addWorksheet('Budget', {
      views: [{ state: 'frozen', ySplit: 6, showGridLines: true }],
    });

    addBanner(
      budgetSheet,
      'F',
      `Monthly Budget vs Actual — ${monthLabel}`,
      `${ledgerTitle}   ·   Period: ${monthLabel} (${monthKey})   ·   Currency: PKR (Rs.)`
    );

    const bMonthRow = budgetSheet.addRow(['Month shown (change it on the Dashboard)', `${monthKey}-01`, '', '', '', '']);
    bMonthRow.getCell(1).font = { name: 'Calibri', size: 10.5, bold: true };
    budgetSheet.addRow([]);

    const budgetHeader = budgetSheet.addRow([
      'Category',
      'Group',
      'Monthly Budget',
      'Spent',
      'Remaining',
      '% Used',
    ]);
    styleHeaderRow(budgetHeader, 'FF0F172A');
    [3, 4, 5, 6].forEach((c) => {
      budgetHeader.getCell(c).alignment = { vertical: 'middle', horizontal: 'right' };
    });

    const actualByCat = new Map<string, number>();
    for (const row of txStats.rows) {
      if (row.typeLabel === 'Expense') {
        actualByCat.set(row.category, (actualByCat.get(row.category) || 0) + row.amount);
      }
    }

    const allBudgetCats = Array.from(
      new Set([...expenseCategoryNames, ...Object.keys(categoryBudgets), ...actualByCat.keys()])
    ).sort((a, b) => a.localeCompare(b));

    let totalBudget = 0;
    let totalSpent = 0;

    allBudgetCats.forEach((cat, idx) => {
      const budget = categoryBudgets[cat] || 0;
      const spent = actualByCat.get(cat) || 0;
      const remaining = budget - spent;
      const pctUsed = budget > 0 ? spent / budget : 0;
      totalBudget += budget;
      totalSpent += spent;

      const r = budgetSheet.addRow([
        cat,
        inferCategoryGroup(cat),
        budget > 0 ? Math.round(budget) : '',
        Math.round(spent),
        budget > 0 ? Math.round(remaining) : '',
        budget > 0 ? pctUsed : '',
      ]);
      applyZebraRow(r, idx % 2 === 1);
      r.getCell(1).alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      r.getCell(2).alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      styleYellowInputCell(r.getCell(3));
      r.getCell(3).alignment = { vertical: 'middle', horizontal: 'right' };
      r.getCell(3).numFmt = PKR_NUM_FMT;
      r.getCell(4).alignment = { vertical: 'middle', horizontal: 'right' };
      r.getCell(4).numFmt = PKR_NUM_FMT;
      r.getCell(5).alignment = { vertical: 'middle', horizontal: 'right' };
      r.getCell(5).numFmt = PKR_NUM_FMT;
      r.getCell(5).font = {
        name: 'Calibri',
        size: 10.5,
        bold: true,
        color: { argb: remaining < 0 ? 'FFBE123C' : 'FF047857' },
      };
      r.getCell(6).alignment = { vertical: 'middle', horizontal: 'right' };
      r.getCell(6).numFmt = PCT_NUM_FMT;
    });

    const totalRem = totalBudget - totalSpent;
    const totalRow = budgetSheet.addRow([
      'TOTAL',
      '',
      Math.round(totalBudget),
      Math.round(totalSpent),
      Math.round(totalRem),
      totalBudget > 0 ? totalSpent / totalBudget : 0,
    ]);
    totalRow.height = 24;
    totalRow.eachCell((cell) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
      cell.border = TOTAL_BORDER;
      cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0F172A' } };
    });
    [3, 4, 5, 6].forEach((c) => {
      totalRow.getCell(c).alignment = { vertical: 'middle', horizontal: 'right' };
    });
    totalRow.getCell(3).numFmt = PKR_NUM_FMT;
    totalRow.getCell(4).numFmt = PKR_NUM_FMT;
    totalRow.getCell(5).numFmt = PKR_NUM_FMT;
    totalRow.getCell(6).numFmt = PCT_NUM_FMT;

    autoFitColumns(budgetSheet, [26, 16, 18, 16, 16, 14], 4, 44);
  }

  // =========================================================================
  // SHEET 6: Accounts (Accounts & Balances)
  // =========================================================================
  if (accounts.length > 0 && scope !== 'loan') {
    const accSheet = workbook.addWorksheet('Accounts', {
      views: [{ state: 'frozen', ySplit: 6, showGridLines: true }],
    });

    addBanner(
      accSheet,
      'L',
      'Accounts & Balances',
      `${ledgerTitle}   ·   ${accounts.length} Accounts   ·   Currency: PKR (Rs.)   ·   Exported: ${exportedStamp}`
    );

    const dateRow = accSheet.addRow(['Balances counted from', `${monthKey}-01`]);
    dateRow.getCell(1).font = { name: 'Calibri', size: 10.5, bold: true };
    accSheet.addRow([]);

    const accHeader = accSheet.addRow([
      'Account Name',
      'Type',
      'Opening Balance',
      'Income In',
      'Expenses Out',
      'Transfers In',
      'Transfers Out',
      'Money from Waqas',
      'Loan Repaid',
      'Current Balance',
      'Real balance today (type it)',
      'Difference (real - tracker)',
    ]);
    styleHeaderRow(accHeader, 'FF0F172A');
    for (let c = 3; c <= 12; c++) {
      accHeader.getCell(c).alignment = { vertical: 'middle', horizontal: 'right' };
    }

    const typeLabels: Record<string, string> = {
      cash: 'Cash',
      mobile_wallet: 'E Wallet',
      bank: 'Bank',
      card: 'Card',
      other: 'Other',
    };

    const byTypeSum = new Map<string, number>();
    let sumOpen = 0;
    let sumInc = 0;
    let sumExp = 0;
    let sumTrIn = 0;
    let sumTrOut = 0;
    let sumLoanIn = 0;
    let sumLoanOut = 0;
    let sumBal = 0;

    accounts.forEach((acc, idx) => {
      const key = acc.name.trim().toLowerCase();
      const inc = txStats.incomeByAcc.get(key) ?? acc.totalIncome;
      const exp = txStats.expenseByAcc.get(key) ?? acc.totalExpense;
      const trIn = txStats.transfersInByAcc.get(key) ?? 0;
      const trOut = txStats.transfersOutByAcc.get(key) ?? 0;
      const loanIn = acc.totalLoanInflow;
      const loanOut = acc.totalLoanOutflow;
      const typeLabel = typeLabels[acc.accountType] || 'Other';

      sumOpen += acc.openingBalance;
      sumInc += inc;
      sumExp += exp;
      sumTrIn += trIn;
      sumTrOut += trOut;
      sumLoanIn += loanIn;
      sumLoanOut += loanOut;
      sumBal += acc.currentBalance;
      byTypeSum.set(typeLabel, (byTypeSum.get(typeLabel) || 0) + acc.currentBalance);

      const r = accSheet.addRow([
        acc.name,
        typeLabel,
        Math.round(acc.openingBalance),
        Math.round(inc),
        Math.round(exp),
        Math.round(trIn),
        Math.round(trOut),
        Math.round(loanIn),
        Math.round(loanOut),
        Math.round(acc.currentBalance),
        '',
        '',
      ]);
      applyZebraRow(r, idx % 2 === 1);
      r.getCell(1).alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      r.getCell(1).font = { name: 'Calibri', size: 10.5, bold: true };
      r.getCell(2).alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      styleYellowInputCell(r.getCell(3));
      styleYellowInputCell(r.getCell(11));

      for (let c = 3; c <= 12; c++) {
        r.getCell(c).alignment = { vertical: 'middle', horizontal: 'right' };
        r.getCell(c).numFmt = PKR_NUM_FMT;
      }
      r.getCell(10).font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF0F172A' } };
    });

    const accTotal = accSheet.addRow([
      'TOTAL',
      '',
      Math.round(sumOpen),
      Math.round(sumInc),
      Math.round(sumExp),
      Math.round(sumTrIn),
      Math.round(sumTrOut),
      Math.round(sumLoanIn),
      Math.round(sumLoanOut),
      Math.round(sumBal),
      '',
      '',
    ]);
    accTotal.height = 24;
    accTotal.eachCell((cell) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
      cell.border = TOTAL_BORDER;
      cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0F172A' } };
    });
    for (let c = 3; c <= 10; c++) {
      accTotal.getCell(c).alignment = { vertical: 'middle', horizontal: 'right' };
      accTotal.getCell(c).numFmt = PKR_NUM_FMT;
    }

    accSheet.addRow([]);
    const typeSumTitle = accSheet.addRow(['Summary by type']);
    typeSumTitle.getCell(1).font = { name: 'Calibri', size: 12, bold: true };
    const typeSumHead = accSheet.addRow(['Type', 'Balance']);
    styleHeaderRow(typeSumHead, 'FF0D9488');
    typeSumHead.getCell(2).alignment = { vertical: 'middle', horizontal: 'right' };

    Array.from(byTypeSum.entries()).forEach(([tLabel, bal], idx) => {
      const r = accSheet.addRow([tLabel, Math.round(bal)]);
      applyZebraRow(r, idx % 2 === 1);
      r.getCell(2).alignment = { vertical: 'middle', horizontal: 'right' };
      r.getCell(2).numFmt = PKR_NUM_FMT;
    });

    const netWorthRow = accSheet.addRow(['Total Net Worth', Math.round(sumBal)]);
    netWorthRow.eachCell((cell) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
      cell.border = TOTAL_BORDER;
      cell.font = { name: 'Calibri', size: 11, bold: true };
    });
    netWorthRow.getCell(2).alignment = { vertical: 'middle', horizontal: 'right' };
    netWorthRow.getCell(2).numFmt = PKR_NUM_FMT;

    autoFitColumns(accSheet, [24, 14, 16, 14, 14, 14, 14, 18, 14, 16, 22, 22], 4, 42);
  }

  // =========================================================================
  // SHEET 7: Monthly Summary (12-Month Yearly Overview)
  // =========================================================================
  if (includeTxSheets) {
    const yearStr = monthKey.slice(0, 4);
    const msSheet = workbook.addWorksheet('Monthly Summary', {
      views: [{ state: 'frozen', ySplit: 6, showGridLines: true }],
    });

    addBanner(
      msSheet,
      'H',
      `Monthly Summary — ${yearStr}`,
      `${ledgerTitle}   ·   Year: ${yearStr}   ·   Currency: PKR (Rs.)`
    );

    const yrRow = msSheet.addRow(['Year', Number(yearStr)]);
    yrRow.getCell(1).font = { name: 'Calibri', size: 10.5, bold: true };
    styleYellowInputCell(yrRow.getCell(2));
    msSheet.addRow([]);

    const msHead = msSheet.addRow([
      'Month',
      'Income (home visits etc.)',
      'From Waqas (living / other)',
      'Total Money In',
      'Expenses',
      'Money Left',
      'Waqas: fee installments paid',
      'Repaid to Waqas',
    ]);
    styleHeaderRow(msHead, 'FF0F172A');
    for (let c = 2; c <= 8; c++) {
      msHead.getCell(c).alignment = { vertical: 'middle', horizontal: 'right' };
    }

    let yIncome = 0;
    let yWaqasLiving = 0;
    let yTotalIn = 0;
    let yExpense = 0;
    let yLeft = 0;
    let yWaqasFee = 0;
    let yRepaid = 0;

    for (let m = 1; m <= 12; m++) {
      const mKey = `${yearStr}-${String(m).padStart(2, '0')}`;
      const mEntries = entries.filter(
        (e) =>
          e.monthKey === mKey &&
          e.type !== 'transfer' &&
          e.category.trim().toLowerCase() !== 'transfer'
      );
      const mInc = mEntries.filter((e) => e.type === 'income').reduce((s, e) => s + e.amount, 0);
      const mExp = mEntries.filter((e) => e.type === 'expense').reduce((s, e) => s + e.amount, 0);

      let mWaqasLiv = 0;
      let mWaqasFee = 0;
      let mRepaid = 0;
      if (includeLoanSheet) {
        for (const l of loans) {
          if (!l.date.startsWith(mKey)) continue;
          if (l.entryType === 'lent') {
            mRepaid += l.amount;
          } else if (l.purpose.toLowerCase().includes('fee')) {
            mWaqasFee += l.amount;
          } else {
            mWaqasLiv += l.amount;
          }
        }
      }

      const mTotalIn = mInc + mWaqasLiv;
      const mLeft = mTotalIn - mExp;

      yIncome += mInc;
      yWaqasLiving += mWaqasLiv;
      yTotalIn += mTotalIn;
      yExpense += mExp;
      yLeft += mLeft;
      yWaqasFee += mWaqasFee;
      yRepaid += mRepaid;

      const r = msSheet.addRow([
        `${mKey}-01`,
        Math.round(mInc),
        Math.round(mWaqasLiv),
        Math.round(mTotalIn),
        Math.round(mExp),
        Math.round(mLeft),
        Math.round(mWaqasFee),
        Math.round(mRepaid),
      ]);
      applyZebraRow(r, m % 2 === 0);
      for (let c = 2; c <= 8; c++) {
        r.getCell(c).alignment = { vertical: 'middle', horizontal: 'right' };
        r.getCell(c).numFmt = PKR_NUM_FMT;
      }
    }

    const ytRow = msSheet.addRow([
      'Year Total',
      Math.round(yIncome),
      Math.round(yWaqasLiving),
      Math.round(yTotalIn),
      Math.round(yExpense),
      Math.round(yLeft),
      Math.round(yWaqasFee),
      Math.round(yRepaid),
    ]);
    ytRow.height = 24;
    ytRow.eachCell((cell) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
      cell.border = TOTAL_BORDER;
      cell.font = { name: 'Calibri', size: 11, bold: true };
    });
    for (let c = 2; c <= 8; c++) {
      ytRow.getCell(c).alignment = { vertical: 'middle', horizontal: 'right' };
      ytRow.getCell(c).numFmt = PKR_NUM_FMT;
    }

    autoFitColumns(msSheet, [14, 24, 24, 18, 16, 16, 26, 18], 4, 36);
  }

  // =========================================================================
  // SHEET 8: Categories (Lookup & Reference Lists)
  // =========================================================================
  if (includeTxSheets) {
    const catSheet = workbook.addWorksheet('Categories', {
      views: [{ showGridLines: true }],
    });

    addBanner(
      catSheet,
      'F',
      `Categories & Reference Lists — ${monthLabel}`,
      `${ledgerTitle}   ·   Synced Expense & Income Categories`
    );

    const catHeader = catSheet.addRow([
      'Expense Categories',
      'Group',
      'Income Categories',
      'Types',
      'Groups',
      'Loan Direction',
    ]);
    styleHeaderRow(catHeader, 'FF0F172A');

    const expCats = Array.from(
      new Set([...expenseCategoryNames, ...Object.keys(categoryBudgets)])
    ).sort((a, b) => a.localeCompare(b));
    const incCats =
      incomeCategoryNames.length > 0
        ? [...incomeCategoryNames].sort((a, b) => a.localeCompare(b))
        : ['Home Visit Money', 'Pocket Money (family)', 'Gift Received', 'Other Income'];
    const typesList = ['Income', 'Expense', 'Transfer'];
    const groupsList = ['Transport', 'Studies', 'Bills', 'Living', 'Other'];
    const dirList = ['Received', 'Repaid'];

    const maxLen = Math.max(expCats.length, incCats.length, groupsList.length);
    for (let i = 0; i < maxLen; i++) {
      const expName = expCats[i] || '';
      const r = catSheet.addRow([
        expName,
        expName ? inferCategoryGroup(expName) : '',
        incCats[i] || '',
        typesList[i] || '',
        groupsList[i] || '',
        dirList[i] || '',
      ]);
      applyZebraRow(r, i % 2 === 1);
    }

    autoFitColumns(catSheet, [26, 16, 26, 14, 16, 16], 2, 42);
  }

  // =========================================================================
  // SHEET 9: University Fees (when fee records exist)
  // =========================================================================
  if (includeTxSheets && universityFees.length > 0) {
    const feeSheet = workbook.addWorksheet('University Fees', {
      views: [{ state: 'frozen', ySplit: 4, showGridLines: true }],
    });
    const instLabel = universityFeeSettings?.institutionName || 'University Fee Ledger';
    const progLabel = universityFeeSettings?.programName ? ` · ${universityFeeSettings.programName}` : '';
    addBanner(
      feeSheet,
      'I',
      `${instLabel}${progLabel}`,
      `${ledgerTitle}   ·   ${universityFees.length} Challan Entries   ·   Currency: PKR (Rs.)   ·   Exported: ${exportedStamp}`
    );

    const feeHead = feeSheet.addRow([
      'Challan Code',
      'Semester',
      'Fee Head',
      'Status',
      'Amount (PKR)',
      'Paid (PKR)',
      'Date',
      'Due Date',
      'Notes',
    ]);
    styleHeaderRow(feeHead, 'FF0F172A');
    [5, 6].forEach((c) => {
      feeHead.getCell(c).alignment = { vertical: 'middle', horizontal: 'right' };
    });

    const sortedFees = [...universityFees].sort((a, b) => a.date.localeCompare(b.date));
    sortedFees.forEach((rawFee, idx) => {
      const f = normalizeUniversityFeeRecord(rawFee);
      const insts = f.installments || [];
      const instSummary =
        insts.length > 0
          ? insts.map((i) => `${i.installmentLabel}: ${i.paymentMethod} (${i.date}) Rs.${Math.round(i.amount)}`).join('; ')
          : f.notes || '';
      const r = feeSheet.addRow([
        f.challanCode,
        f.semester,
        f.feeHead,
        f.status.toUpperCase(),
        Math.round(f.amount),
        Math.round(f.paidAmount),
        f.date,
        f.dueDate || '',
        instSummary || f.notes || '',
      ]);
      applyZebraRow(r, idx % 2 === 1);
      r.getCell(5).alignment = { vertical: 'middle', horizontal: 'right' };
      r.getCell(5).numFmt = PKR_NUM_FMT;
      r.getCell(6).alignment = { vertical: 'middle', horizontal: 'right' };
      r.getCell(6).numFmt = PKR_NUM_FMT;
    });

    autoFitColumns(feeSheet, [14, 16, 22, 12, 16, 16, 14, 14, 34], 3, 48);
  }

  // Trigger browser download
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  const safeTitle =
    ledgerTitle.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'ExpTracker';
  const suffix =
    scope === 'loan'
      ? 'Waqas_Loan'
      : scope === 'transactions'
        ? `${monthKey}_Transactions`
        : `${monthKey}_Student_Tracker`;
  anchor.href = url;
  anchor.download = fileNameOverride || `${safeTitle}_${suffix}.xlsx`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export async function downloadImportTemplateExcel(): Promise<void> {
  const todayMonth = getCurrentMonthKey();
  await exportMonthlyExcel({
    entries: [
      {
        id: 'tpl-1',
        ownerId: 'tpl',
        type: 'income',
        amount: 1000,
        category: 'Home Visit Money',
        subcategory: '',
        date: `${todayMonth}-01`,
        monthKey: todayMonth,
        paymentMethod: 'Wallet',
        description: 'Home visit pocket money',
      },
      {
        id: 'tpl-2',
        ownerId: 'tpl',
        type: 'expense',
        amount: 150,
        category: 'Green Bus',
        subcategory: 'Campus Commute',
        date: `${todayMonth}-02`,
        monthKey: todayMonth,
        paymentMethod: 'Wallet',
        description: 'Morning bus fare',
      },
      {
        id: 'tpl-3',
        ownerId: 'tpl',
        type: 'expense',
        amount: 1500,
        category: 'Internet Package',
        subcategory: 'Jazz Monthly',
        date: `${todayMonth}-03`,
        monthKey: todayMonth,
        paymentMethod: 'EasyPaisa',
        description: 'Monthly data bundle [Validity: 30d]',
      },
      {
        id: 'tpl-4',
        ownerId: 'tpl',
        txCode: 'TX-004',
        includeInShare: false,
        type: 'transfer',
        amount: 500,
        category: 'Transfer',
        subcategory: 'Wallet → Upaisa',
        date: `${todayMonth}-04`,
        monthKey: todayMonth,
        paymentMethod: 'Wallet',
        transferToAccount: 'Upaisa',
        description: 'Transferred from Wallet to Upaisa · Savings transfer',
      },
    ],
    loans: [
      {
        id: 'tpl-l1',
        ownerId: 'tpl',
        loanCode: 'WL-001',
        entryType: 'lent',
        amount: 5000,
        purpose: 'Living expenses',
        date: `${todayMonth}-02`,
        paymentMethod: 'Wallet',
        description: 'Sample Waqas living expense support',
      },
      {
        id: 'tpl-l2',
        ownerId: 'tpl',
        loanCode: 'WL-002',
        entryType: 'repayment',
        amount: 1000,
        purpose: 'Partial Repayment',
        date: `${todayMonth}-10`,
        paymentMethod: 'EasyPaisa',
        description: 'Sample repayment to Waqas',
      },
    ],
    accounts: [
      {
        id: 'acc-1',
        name: 'Wallet',
        accountType: 'cash',
        openingBalance: 380,
        totalIncome: 1000,
        totalExpense: 150,
        totalLoanInflow: 0,
        totalLoanOutflow: 0,
        currentBalance: 730,
        transactionCount: 2,
        loanCount: 1,
        isSaved: true,
      },
      {
        id: 'acc-2',
        name: 'EasyPaisa',
        accountType: 'mobile_wallet',
        openingBalance: 80,
        totalIncome: 0,
        totalExpense: 1500,
        totalLoanInflow: 1000,
        totalLoanOutflow: 0,
        currentBalance: -420,
        transactionCount: 1,
        loanCount: 1,
        isSaved: true,
      },
      {
        id: 'acc-3',
        name: 'Upaisa',
        accountType: 'mobile_wallet',
        openingBalance: 10,
        totalIncome: 0,
        totalExpense: 0,
        totalLoanInflow: 0,
        totalLoanOutflow: 0,
        currentBalance: 510,
        transactionCount: 1,
        loanCount: 0,
        isSaved: true,
      },
    ],
    monthlyConfig: {
      monthKey: todayMonth,
      ownerId: 'tpl',
      openingBalance: 470,
      categoryBudgets: {
        'Green Bus': 2400,
        Van: 3000,
        'Other Travel': 700,
        Stationery: 1000,
        'Internet Package': 1500,
      },
    },
    expenseCategoryNames: [
      'Green Bus',
      'Van',
      'InDrive',
      'Other Travel',
      'Stationery',
      'Printing & Copies',
      'Books & Study Material',
      'University Fee',
      'Internet Package',
      'Mobile Load',
      'Rent & Utilities',
      'Food & Snacks',
      'Personal Care',
      'Shopping',
      'Entertainment',
      'Family & Gifts',
      'Other',
    ],
    incomeCategoryNames: [
      'Home Visit Money',
      'Pocket Money (family)',
      'Gift Received',
      'Other Income',
    ],
    monthKey: todayMonth,
    ledgerTitle: 'ExpTracker Import Template',
    scope: 'combined',
    fileNameOverride: 'excel_import_format.xlsx',
  });
}

export async function exportUniversityFeesExcel({
  fees,
  settings,
  ledgerTitle,
}: {
  fees: UniversityFeeEntry[];
  settings: UniversityFeeSettings | null;
  ledgerTitle: string;
}): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'ExpTracker';
  workbook.created = new Date();

  const feeSheet = workbook.addWorksheet('University Fees', {
    views: [{ state: 'frozen', ySplit: 4, showGridLines: true }],
  });
  const inst = settings?.institutionName || 'Abasyn University Islamabad Campus';
  const prog = settings?.programName || 'BS Civil Engineering';
  addBanner(
    feeSheet,
    'J',
    `University Fee & Challan Ledger — ${inst}`,
    `${prog}   ·   ${ledgerTitle}   ·   ${fees.length} Challans   ·   Currency: PKR (Rs.)`
  );

  const head = feeSheet.addRow([
    'Challan Code',
    'Semester',
    'Fee Head',
    'Status',
    'Total Amount (PKR)',
    'Paid Amount (PKR)',
    'Remaining (PKR)',
    'Paid / Logged Date',
    'Due Date',
    'Method & Notes',
  ]);
  styleHeaderRow(head, 'FF0F172A');
  [5, 6, 7].forEach((c) => {
    head.getCell(c).alignment = { vertical: 'middle', horizontal: 'right' };
  });

  const sorted = [...fees].map(normalizeUniversityFeeRecord).sort((a, b) => a.date.localeCompare(b.date));
  let totalCharged = 0;
  let totalPaid = 0;

  sorted.forEach((f, idx) => {
    const paid = f.paidAmount;
    const rem = Math.max(0, f.amount - paid);
    totalCharged += f.amount;
    totalPaid += paid;
    const insts = f.installments || [];
    const summaryLabel =
      insts.length > 0
        ? `${insts.length} payment(s): ${insts.map((i) => `${i.installmentLabel} (${i.paymentMethod})`).join(', ')}`
        : f.notes
          ? `${f.paymentMethod} — ${f.notes}`
          : f.paymentMethod;
    const r = feeSheet.addRow([
      f.challanCode,
      f.semester,
      f.feeHead,
      f.status.toUpperCase(),
      Math.round(f.amount),
      Math.round(paid),
      Math.round(rem),
      f.date,
      f.dueDate || '',
      summaryLabel,
    ]);
    applyZebraRow(r, idx % 2 === 1);
    [5, 6, 7].forEach((c) => {
      r.getCell(c).alignment = { vertical: 'middle', horizontal: 'right' };
      r.getCell(c).numFmt = PKR_NUM_FMT;
    });
  });

  const totalRem = Math.max(0, (settings?.totalFeeTarget || totalCharged) - totalPaid);
  const totRow = feeSheet.addRow([
    'TOTAL',
    '',
    '',
    '',
    Math.round(totalCharged),
    Math.round(totalPaid),
    Math.round(totalRem),
    '',
    '',
    '',
  ]);
  totRow.height = 24;
  totRow.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    cell.border = TOTAL_BORDER;
    cell.font = { name: 'Calibri', size: 11, bold: true };
  });
  [5, 6, 7].forEach((c) => {
    totRow.getCell(c).alignment = { vertical: 'middle', horizontal: 'right' };
    totRow.getCell(c).numFmt = PKR_NUM_FMT;
  });

  autoFitColumns(feeSheet, [14, 15, 22, 12, 18, 18, 16, 16, 14, 42], 3, 56);

  // Add second sheet with per-installment breakdown
  const instSheet = workbook.addWorksheet('Installment Payments', {
    views: [{ state: 'frozen', ySplit: 4, showGridLines: true }],
  });
  addBanner(
    instSheet,
    'G',
    `Installment Payments Breakdown — ${inst}`,
    `${prog}   ·   Per-Installment Wallet & Receipt Log   ·   Currency: PKR (Rs.)`
  );
  const instHead = instSheet.addRow([
    'Challan Code',
    'Semester & Fee Head',
    'Installment',
    'Payment Date',
    'Wallet / Method',
    'Amount (PKR)',
    'Notes',
  ]);
  styleHeaderRow(instHead, 'FF0F766E');
  instHead.getCell(6).alignment = { vertical: 'middle', horizontal: 'right' };

  let instRowIdx = 0;
  for (const fee of sorted) {
    const insts = resolveUniversityFeeInstallments(fee);
    for (const instItem of insts) {
      const r = instSheet.addRow([
        fee.challanCode,
        `${fee.semester} · ${fee.feeHead}`,
        instItem.installmentLabel,
        instItem.date,
        instItem.paymentMethod,
        Math.round(instItem.amount),
        instItem.notes || '',
      ]);
      applyZebraRow(r, instRowIdx % 2 === 1);
      r.getCell(6).alignment = { vertical: 'middle', horizontal: 'right' };
      r.getCell(6).numFmt = PKR_NUM_FMT;
      instRowIdx += 1;
    }
  }
  autoFitColumns(instSheet, [14, 28, 18, 14, 24, 18, 36], 3, 52);

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `ExpTracker_University_Fees_${getCurrentMonthKey()}.xlsx`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

