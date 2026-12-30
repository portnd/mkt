import { AppError, err, ok, type Result } from '@agency-os/kernel';
import { parseCsv } from './csv.js';
import { isStoreCode, MAX_STORE_CODE_CHARS } from './location.js';
import { MAX_PERFORMANCE_COUNT, type CountKey, type PerformanceCounts } from './performance.js';
import { charLength, cleanLine } from './validation.js';

/**
 * A strict reader for the Business Profile Manager "Performance Report" (Actions → Download →
 * Insights), ADR 0074. The file is untrusted text: it is read once, never evaluated, bounded
 * before parsing (bytes, rows, columns, field length by the CSV reader), and only integers in the
 * known columns and the store code are ever kept.
 *
 * Layout: a header row (English or Thai column names); a description row (the first four cells
 * empty, then descriptions) that is skipped; then one business per row. The file name carries the period, but
 * the caller states it: a name is never trusted.
 */

/** A report lists a handful of businesses; more is a file for another purpose. */
export const MAX_INSIGHTS_ROWS = 50;

const HEADER_TO_KEY: Readonly<Record<string, CountKey>> = {
  'google search - mobile': 'searchMobile',
  'google search - desktop': 'searchDesktop',
  'google maps - mobile': 'mapsMobile',
  'google maps - desktop': 'mapsDesktop',
  calls: 'calls',
  messages: 'messages',
  bookings: 'bookings',
  directions: 'directions',
  'website clicks': 'websiteClicks',
};

/** Columns of the report that carry no figure we keep. */
const IDENTITY_COLUMNS = ['store code', 'business name', 'address', 'labels'] as const;
/** Figures for restaurants and hotels: ignored when zero and reported as ignored otherwise. */
const IGNORED_COLUMNS = ['food orders', 'food menu clicks', 'hotel bookings'] as const;
export type IgnoredColumn = (typeof IGNORED_COLUMNS)[number];

const KNOWN_COLUMNS: ReadonlySet<string> = new Set([
  ...IDENTITY_COLUMNS,
  ...Object.keys(HEADER_TO_KEY),
  ...IGNORED_COLUMNS,
]);

/**
 * The report is written in the language of the account that downloads it: a Thai account gets Thai
 * column names. These are the Thai names of the sixteen columns (as Google writes them, compared
 * after Unicode compatibility folding so "จํา" and "จำ" are the same), each with its English
 * name. Any other language is refused as an unknown report, never guessed.
 */
const THAI_HEADERS: readonly (readonly [string, string])[] = [
  ['รหัสร้านค้า', 'store code'],
  ['ชื่อธุรกิจ', 'business name'],
  ['ที่อยู่', 'address'],
  ['ป้ายกำกับ', 'labels'],
  ['google search - มือถือ', 'google search - mobile'],
  ['google search - เดสก์ท็อป', 'google search - desktop'],
  ['google maps - มือถือ', 'google maps - mobile'],
  ['google maps - เดสก์ท็อป', 'google maps - desktop'],
  ['การโทร', 'calls'],
  ['ข้อความ', 'messages'],
  ['การจอง', 'bookings'],
  ['เส้นทาง', 'directions'],
  ['การคลิกในเว็บไซต์', 'website clicks'],
  ['คำสั่งซื้ออาหาร', 'food orders'],
  ['การคลิกเมนูอาหาร', 'food menu clicks'],
  ['การจองโรงแรม', 'hotel bookings'],
];
const THAI_TO_ENGLISH: ReadonlyMap<string, string> = new Map(
  THAI_HEADERS.map(([thai, english]) => [thai.normalize('NFKC'), english]),
);

/** The English name of a column, whichever of the two languages the file is in. */
function canonicalColumn(name: string): string {
  return THAI_TO_ENGLISH.get(name.normalize('NFKC')) ?? name;
}

/** Without these a row cannot be matched or read at all. */
const REQUIRED_COLUMNS = ['store code', ...Object.keys(HEADER_TO_KEY)] as const;

export interface IgnoredFigure {
  readonly column: IgnoredColumn;
  readonly value: number;
}

export interface InsightsRow {
  /** The row's line in the file (1 = header), for messages. */
  readonly row: number;
  readonly storeCode: string;
  /** The business name as the file gives it: shown in the import report, never stored. */
  readonly businessName: string;
  readonly counts: PerformanceCounts;
  /** Non-zero figures of columns this engine does not keep. */
  readonly ignored: readonly IgnoredFigure[];
}

function refused(message: string, details: Readonly<Record<string, unknown>> = {}): AppError {
  return new AppError('VALIDATION_FAILED', `Invalid Insights file: ${message}`, {
    details: { field: 'csv', ...details },
  });
}

const isDigits = (value: string): boolean =>
  value !== '' && Array.from(value).every((char) => char >= '0' && char <= '9');

/** The whole-number value of an integer cell, or undefined (signs, decimals, text, formulas). */
function cellCount(cell: string): number | undefined {
  const text = cell.trim();
  // Up to ten digits: a safe integer and no more than the column allows.
  if (!isDigits(text) || text.length > 10) return undefined;
  const value = Number(text);
  return value <= MAX_PERFORMANCE_COUNT ? value : undefined;
}

/**
 * Reads the report: all rows or none, the first problem named with its row. The description row
 * is recognised by its empty identity cells and skipped; every other row must carry a store code.
 */
export function readInsightsReport(csv: string): Result<readonly InsightsRow[], AppError> {
  const table = parseCsv(csv);
  if (!table.ok) return err(refused(table.error.message.replace(/^Invalid CSV: /u, '')));
  const { rows } = table.value;
  const header = table.value.header.map(canonicalColumn);

  const unknown = header.filter((name) => !KNOWN_COLUMNS.has(name));
  if (unknown.length > 0) {
    return err(refused('this is not a Business Profile Performance Report (unknown columns)'));
  }
  const missing = REQUIRED_COLUMNS.filter((name) => !header.includes(name));
  if (missing.length > 0) {
    return err(refused(`columns are missing: ${missing.join(', ')}`));
  }

  const at = (name: string): number => header.indexOf(name);
  const storeCodeAt = at('store code');
  const nameAt = at('business name');
  const identityAt = IDENTITY_COLUMNS.map(at).filter((index) => index !== -1);

  // Row 2 of the file (the first data row) describes the columns: its identity cells are empty.
  const [first, ...rest] = rows;
  const describes =
    first !== undefined && identityAt.every((index) => (first[index] ?? '').trim() === '');
  const data = describes ? rest : rows;
  if (data.length === 0) return err(refused('there is no business row'));
  if (data.length > MAX_INSIGHTS_ROWS) {
    return err(
      refused(`more than ${String(MAX_INSIGHTS_ROWS)} businesses`, { maxRows: MAX_INSIGHTS_ROWS }),
    );
  }

  const seen = new Set<string>();
  const out: InsightsRow[] = [];
  for (const [index, cells] of data.entries()) {
    // Header is line 1; the description row, when there is one, line 2.
    const line = index + (describes ? 3 : 2);
    const storeCode = (cells[storeCodeAt] ?? '').trim();
    if (!isStoreCode(storeCode)) {
      return err(
        refused(`the store code must be digits (up to ${String(MAX_STORE_CODE_CHARS)})`, {
          row: line,
        }),
      );
    }
    if (seen.has(storeCode)) {
      return err(refused('the same store code appears twice', { row: line }));
    }
    seen.add(storeCode);

    const counts: Partial<Record<CountKey, number>> = {};
    for (const [name, key] of Object.entries(HEADER_TO_KEY)) {
      const value = cellCount(cells[at(name)] ?? '');
      if (value === undefined) {
        return err(refused(`"${name}" must be a whole number, 0 or more`, { row: line }));
      }
      counts[key] = value;
    }
    const ignored: IgnoredFigure[] = [];
    for (const column of IGNORED_COLUMNS) {
      const position = at(column);
      if (position === -1) continue;
      const value = cellCount(cells[position] ?? '');
      if (value === undefined) {
        return err(refused(`"${column}" must be a whole number, 0 or more`, { row: line }));
      }
      if (value > 0) ignored.push({ column, value });
    }
    const name = nameAt === -1 ? '' : cleanLine(cells[nameAt] ?? '');
    out.push({
      row: line,
      storeCode,
      // Shown back to the user in the report only; capped so a hostile cell cannot flood it.
      businessName: charLength(name) > 200 ? Array.from(name).slice(0, 200).join('') : name,
      counts: counts as PerformanceCounts,
      ignored,
    });
  }
  return ok(out);
}
