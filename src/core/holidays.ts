/**
 * 节假日 / 补班日数据与查询（纯数据，无副作用）。
 *
 * 数据来自 2026 / 2027 国务院放假安排；覆盖年份由 ranges 自身推导，
 * 不在判定函数里硬编码年份（D4）。
 */

export interface HolidaySegment {
  readonly label: string;
  readonly from: string; // ISO 'YYYY-MM-DD'（含）
  readonly to: string; // ISO 'YYYY-MM-DD'（含）
}

export interface HolidayData {
  readonly ranges: readonly HolidaySegment[];
  readonly makeups: readonly string[];
  /** `${min(coveredYears())}-01-01` */
  readonly from: string;
  /** `${max(coveredYears())}-12-31` */
  readonly to: string;
}

// 2026：元旦 01-01..01-03 / 春节 02-15..02-23 / 清明 04-04..04-06 / 劳动节 05-01..05-05
//       端午 06-19..06-21 / 中秋 09-25..09-27 / 国庆 10-01..10-07
// 2027：元旦 01-01..01-03 / 春节 02-05..02-13 / 清明 04-03..04-05 / 劳动节 05-01..05-05
//       端午 06-09..06-09 / 中秋 09-15..09-15 / 国庆 10-01..10-07
export const HOLIDAY_RANGES: readonly HolidaySegment[] = [
  { label: '元旦', from: '2026-01-01', to: '2026-01-03' },
  { label: '春节', from: '2026-02-15', to: '2026-02-23' },
  { label: '清明', from: '2026-04-04', to: '2026-04-06' },
  { label: '劳动节', from: '2026-05-01', to: '2026-05-05' },
  { label: '端午', from: '2026-06-19', to: '2026-06-21' },
  { label: '中秋', from: '2026-09-25', to: '2026-09-27' },
  { label: '国庆', from: '2026-10-01', to: '2026-10-07' },
  { label: '元旦', from: '2027-01-01', to: '2027-01-03' },
  { label: '春节', from: '2027-02-05', to: '2027-02-13' },
  { label: '清明', from: '2027-04-03', to: '2027-04-05' },
  { label: '劳动节', from: '2027-05-01', to: '2027-05-05' },
  { label: '端午', from: '2027-06-09', to: '2027-06-09' },
  { label: '中秋', from: '2027-09-15', to: '2027-09-15' },
  { label: '国庆', from: '2027-10-01', to: '2027-10-07' },
];

export const MAKEUPS = [
  '2026-01-04', '2026-02-14', '2026-02-28', '2026-05-09', '2026-09-20', '2026-10-10',
  '2027-01-31', '2027-02-14', '2027-05-08', '2027-09-26', '2027-10-09',
] as const;

function yearsFromRanges(): readonly number[] {
  const years = new Set<number>();
  for (const range of HOLIDAY_RANGES) years.add(Number(range.from.slice(0, 4)));
  return [...years].sort((a, b) => a - b);
}

const COVERED_YEARS = yearsFromRanges();

/** 从 ranges 去重取年；禁止硬编码年份。 */
export function coveredYears(): readonly number[] {
  return COVERED_YEARS.slice();
}

const MIN_YEAR = COVERED_YEARS[0];
const MAX_YEAR = COVERED_YEARS[COVERED_YEARS.length - 1];

// from/to 必须由年份集合推导，不能取「最后一段假期区间的 to」
//（最后一段是 2027 国庆 10-07，若用它当覆盖上界会漏判 2027-10-08..12-31）。
export const HOLIDAY_DATA: HolidayData = {
  ranges: HOLIDAY_RANGES,
  makeups: MAKEUPS,
  from: `${MIN_YEAR}-01-01`,
  to: `${MAX_YEAR}-12-31`,
};

export const HOLIDAY_MIN: string = HOLIDAY_DATA.from;
export const HOLIDAY_MAX: string = HOLIDAY_DATA.to;

/** date ∈ [from, to]，其中 from/to 由 coveredYears 的 min/max 年生成。 */
export function coveredByData(date: string): boolean {
  return date >= HOLIDAY_DATA.from && date <= HOLIDAY_DATA.to;
}

export function holidaySegment(date: string): HolidaySegment | null {
  return HOLIDAY_RANGES.find(range => date >= range.from && date <= range.to) ?? null;
}

export function holidayLabel(date: string): string | null {
  return holidaySegment(date)?.label ?? null;
}

export function isHoliday(date: string): boolean {
  return holidaySegment(date) !== null;
}

export function isMakeupDay(date: string): boolean {
  return (MAKEUPS as readonly string[]).includes(date);
}
