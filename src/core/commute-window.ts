/**
 * 「激活起始日 + 30 天窗口」通勤成本内核（全纯函数）。
 *
 * 金额单位约定：参与计算的金额一律为「角」（1 元 = 10 角）的整数，字段名以 Jiao 结尾。
 * 唯一例外：PurchaseAdvice.avgYuan 为「元」小数（展示层 toFixed(1)）。
 * 日期一律走本地 Date（new Date(y, m-1, d) / setDate），不用 UTC 解析与毫秒切片。
 */
import { DISCOUNT_THRESHOLDS, PASSES } from './cost.ts';
import type { RidePass } from './cost.ts';
import { coveredByData, holidayLabel, isHoliday, isMakeupDay } from './holidays.ts';

export type { RidePass };

export const WINDOW_LEN = 30;
export const WINDOW_MIN_START = '2026-01-01';
export const WINDOW_MAX_START = '2027-12-02';
export const DEFAULT_START = '2026-12-01';
export const DEFAULT_WORKDAY_JIAO = 60; // 6 元/程
export const DEFAULT_NONWORKDAY_JIAO = 60; // 6 元/程
export const FARE_MIN = 3; // 元
export const FARE_MAX = 15; // 元
/** 门槛从 cost.ts 的 final 方案派生（90 元 → 900 角），禁止本地另写 900。 */
export const DISCOUNT_THRESHOLD_JIAO = DISCOUNT_THRESHOLDS.final * 10;
export const DISCOUNT_RATE = 0.9;
/** 仅用于比较，可为小数，不入金额。 */
export const TIE_EPSILON_JIAO = 0.05;

const WINDOW_MAX_END = '2027-12-31';

export type DayKind = 'D' | 'Wk' | 'H';
export type TripMode = 'sequential' | 'optimal';

export interface WindowDay {
  readonly date: string;
  readonly weekday: number; // 0=周日..6=周六
}
export interface ClassifiedDay extends WindowDay {
  readonly kind: DayKind;
  readonly holidayName: string | null;
}
export interface ClassifyOptions {
  readonly saturdayWork: boolean;
  readonly makeup: boolean;
}
export interface WindowSummary {
  readonly days: readonly ClassifiedDay[];
  readonly workdays: number; // |D|
  readonly weekendDays: number; // |Wk|
  readonly holidays: number; // |H|
  readonly nonWorkDates: readonly string[]; // N = 升序 Wk ∪ H
  readonly r0: number; // 2 * |D|
  readonly uncoveredDates: readonly string[]; // 节假日数据未覆盖的日期（降级提示用）
}
export interface Trip {
  readonly date: string;
  /** 单位：角（1/10 元），整数 */
  readonly fareJiao: number;
}
export interface TripOptions {
  /** 单位：角（1/10 元），整数 */
  readonly workdayJiao: number;
  /** 单位：角（1/10 元），整数 */
  readonly nonWorkdayJiao: number;
  readonly weekendTrips: number;
}
export interface PassRow {
  readonly key: 'gray' | 'pass35' | 'pass45' | 'pass60' | 'pass90';
  readonly label: string;
  readonly rides: number; // gray 行 = 0
  /** 单位：角（1/10 元），整数；= PASSES.price × 10；gray 行 = 0 */
  readonly priceJiao: number;
  /** 单位：角（1/10 元），整数 */
  readonly seqJiao: number; // 顺序口径
  /** 单位：角（1/10 元），整数 */
  readonly optJiao: number; // 最优口径
  readonly used: number; // min(R, n)；gray = R
  readonly remain: number; // max(0, n − R)；gray = 0
  readonly gap: number; // max(0, R − n)；gray = 0
  readonly isBestSeq: boolean;
  readonly isBestOpt: boolean;
}
export interface PassComparison {
  readonly rows: readonly PassRow[]; // [gray, 35, 45, 60, 90]
  readonly bestSeq: PassRow;
  readonly bestOpt: PassRow;
  /** 单位：角（1/10 元），整数 */
  readonly minSeqJiao: number;
  readonly rides: number; // = trips.length
}
export interface PurchaseAdvice {
  readonly row: PassRow; // 顺序口径最低的方案（并列取第一个）
  readonly label: string;
  readonly rides: number;
  readonly weekendTrips: number;
  /** 单位：角（1/10 元），整数 */
  readonly costJiao: number; // = row.seqJiao
  /** 单位：元（可为小数），展示时 toFixed(1) */
  readonly avgYuan: number;
  readonly coverText: string;
  readonly expiresOn: string; // addDays(start, WINDOW_LEN - 1)
  /** 单位：角（1/10 元），整数 */
  readonly savingJiao: number; // 同方案 seq − opt
}

// ——— 日期工具（一律本地 Date）———

export function ymdToLocalDate(iso: string): Date {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function localDateToYmd(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addDays(iso: string, days: number): string {
  const date = ymdToLocalDate(iso);
  date.setDate(date.getDate() + days);
  return localDateToYmd(date);
}

export function monthKey(iso: string): string {
  return iso.slice(0, 7);
}

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return localDateToYmd(ymdToLocalDate(value)) === value;
}

export function windowEnd(start: string, len = WINDOW_LEN): string {
  return addDays(start, len - 1);
}

export function checkWindow(start: string, len = WINDOW_LEN): boolean {
  if (!isIsoDate(start) || len < 1) return false;
  const end = windowEnd(start, len);
  return start >= WINDOW_MIN_START && isIsoDate(end) && end <= WINDOW_MAX_END;
}

export function clampWindowStart(start: string): string {
  if (!isIsoDate(start)) return DEFAULT_START;
  if (start < WINDOW_MIN_START) return WINDOW_MIN_START;
  if (start > WINDOW_MAX_START) return WINDOW_MAX_START;
  return start;
}

// ——— 窗口与判定 ———

export function buildWindow(start: string, len = WINDOW_LEN): WindowDay[] {
  const days: WindowDay[] = [];
  for (let i = 0; i < len; i++) {
    const iso = addDays(start, i);
    days.push({ date: iso, weekday: ymdToLocalDate(iso).getDay() });
  }
  return days;
}

/** 三段判定优先级严格固定：H > Sat > MAKEUP > Wk > D。 */
export function classifyDay(day: WindowDay, opts: ClassifyOptions): DayKind {
  if (isHoliday(day.date)) return 'H';
  if (opts.saturdayWork && day.weekday === 6) return 'D';
  if (opts.makeup && isMakeupDay(day.date)) return 'D';
  if (day.weekday === 0 || day.weekday === 6) return 'Wk';
  return 'D';
}

export function summarizeWindow(days: readonly WindowDay[], opts: ClassifyOptions): WindowSummary {
  const classified: ClassifiedDay[] = days.map(day => ({
    ...day,
    kind: classifyDay(day, opts),
    holidayName: holidayLabel(day.date),
  }));
  const workdays = classified.filter(day => day.kind === 'D').length;
  const weekendDays = classified.filter(day => day.kind === 'Wk').length;
  const holidays = classified.filter(day => day.kind === 'H').length;
  const nonWorkDates = classified.filter(day => day.kind !== 'D').map(day => day.date).sort();
  const uncoveredDates = classified.filter(day => !coveredByData(day.date)).map(day => day.date);
  return {
    days: classified,
    workdays,
    weekendDays,
    holidays,
    nonWorkDates,
    r0: 2 * workdays,
    uncoveredDates,
  };
}

// ——— 次数与成本 ———

export function clampWeekendTrips(k: number, summary: WindowSummary): number {
  if (!Number.isFinite(k)) return 0;
  return Math.max(0, Math.min(Math.trunc(k), summary.nonWorkDates.length));
}

export function ridesForWindow(summary: WindowSummary, weekendTrips: number): number {
  return summary.r0 + 2 * clampWeekendTrips(weekendTrips, summary);
}

/** 按日期升序平铺，同一天两程相邻；仅被选中的非工作日产生 trips。 */
export function buildTrips(summary: WindowSummary, opts: TripOptions): Trip[] {
  const used = new Set(summary.nonWorkDates.slice(0, clampWeekendTrips(opts.weekendTrips, summary)));
  const trips: Trip[] = [];
  for (const day of summary.days) {
    const fareJiao = day.kind === 'D'
      ? opts.workdayJiao
      : used.has(day.date) ? opts.nonWorkdayJiao : null;
    if (fareJiao === null) continue;
    trips.push({ date: day.date, fareJiao });
    trips.push({ date: day.date, fareJiao });
  }
  return trips;
}

/** 'YYYY-MM' → 该自然月的角总额。 */
export function splitByMonth(trips: readonly Trip[]): Map<string, number> {
  const buckets = new Map<string, number>();
  for (const trip of trips) {
    const key = monthKey(trip.date);
    buckets.set(key, (buckets.get(key) ?? 0) + trip.fareJiao);
  }
  return buckets;
}

/** 角整数入口：仅超出门槛的部分打 9 折；不 floor/ceil/round。 */
export function discountForMonth(jiao: number): number {
  return jiao <= DISCOUNT_THRESHOLD_JIAO
    ? jiao
    : DISCOUNT_THRESHOLD_JIAO + (jiao - DISCOUNT_THRESHOLD_JIAO) * DISCOUNT_RATE;
}

/** 不买卡：逐自然月分桶累加，禁止整窗套一次门槛。 */
export function grayTotal(trips: readonly Trip[]): number {
  let total = 0;
  for (const jiao of splitByMonth(trips).values()) total += discountForMonth(jiao);
  return total;
}

/**
 * 计次票成本（角）。
 * sequential：按日期升序，前 n 程用卡，其后各程按自身单价全价。
 * optimal：卡覆盖最贵 n 程，溢出为最便宜的 R−n 程（等价比 sortDesc 后取 n..R−1）。
 * R ≤ n 时恒为卡价；计次票不参与满额 9 折。
 */
export function passCost(trips: readonly Trip[], pass: RidePass, mode: TripMode): number {
  const priceJiao = pass.price * 10;
  const rides = trips.length;
  if (rides <= pass.rides) return priceJiao;
  let overflowJiao = 0;
  if (mode === 'sequential') {
    for (let i = pass.rides; i < rides; i++) overflowJiao += trips[i].fareJiao;
  } else {
    const sorted = [...trips].sort((a, b) => b.fareJiao - a.fareJiao);
    for (let i = pass.rides; i < sorted.length; i++) overflowJiao += sorted[i].fareJiao;
  }
  return priceJiao + overflowJiao;
}

export function isTie(a: number, b: number): boolean {
  return Math.abs(a - b) < TIE_EPSILON_JIAO;
}

type RawPassRow = Omit<PassRow, 'isBestSeq' | 'isBestOpt'>;

export function comparePasses(trips: readonly Trip[], passes: readonly RidePass[]): PassComparison {
  const rides = trips.length;
  const grayJiao = grayTotal(trips);
  const rawRows: RawPassRow[] = [{
    key: 'gray',
    label: '不买卡（单程票 + 满额 9 折）',
    rides: 0,
    priceJiao: 0,
    seqJiao: grayJiao,
    optJiao: grayJiao,
    used: rides,
    remain: 0,
    gap: 0,
  }];
  for (const pass of passes) {
    const used = Math.min(rides, pass.rides);
    rawRows.push({
      key: `pass${pass.rides}` as PassRow['key'],
      label: `计次票 ${pass.rides} 次`,
      rides: pass.rides,
      priceJiao: pass.price * 10,
      seqJiao: passCost(trips, pass, 'sequential'),
      optJiao: passCost(trips, pass, 'optimal'),
      used,
      remain: Math.max(0, pass.rides - rides),
      gap: Math.max(0, rides - pass.rides),
    });
  }

  const minSeqJiao = Math.min(...rawRows.map(row => row.seqJiao));
  const minOptJiao = Math.min(...rawRows.map(row => row.optJiao));
  const rows: PassRow[] = rawRows.map(row => ({
    ...row,
    isBestSeq: isTie(row.seqJiao, minSeqJiao),
    isBestOpt: isTie(row.optJiao, minOptJiao),
  }));
  const bestSeq = rows.find(row => row.isBestSeq) ?? rows[0];
  const bestOpt = rows.find(row => row.isBestOpt) ?? rows[0];
  return { rows, bestSeq, bestOpt, minSeqJiao, rides };
}

export function advisePurchase(
  comparison: PassComparison,
  summary: WindowSummary,
  weekendTrips: number,
  start: string,
): PurchaseAdvice {
  const row = comparison.bestSeq;
  const coverText = row.key === 'gray'
    ? '—'
    : row.remain > 0
      ? `已覆盖 ${row.used} / ${row.rides} 程 · 规划剩余 ${row.remain} 次`
      : row.gap > 0
        ? `还差 ${row.gap} 程不覆盖，需另购单程票`
        : `已覆盖 ${row.used} / ${row.rides} 程`;
  return {
    row,
    label: row.label,
    rides: comparison.rides,
    weekendTrips: clampWeekendTrips(weekendTrips, summary),
    costJiao: row.seqJiao,
    avgYuan: comparison.rides > 0 ? row.seqJiao / comparison.rides / 10 : 0,
    coverText,
    expiresOn: addDays(start, WINDOW_LEN - 1),
    savingJiao: row.seqJiao - row.optJiao,
  };
}

export function yuan(jiao: number): string {
  return (jiao / 10).toFixed(1);
}

/** 参考价采用：只夹取到 [3, 15] 元，永不自动改写用户设定。 */
export function clampFare(value: number): number {
  return Math.min(FARE_MAX, Math.max(FARE_MIN, value));
}
