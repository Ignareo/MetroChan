/**
 * 站到站窗口视图：只拼字符串、不读 DOM 状态。
 * 5 列成本表 / 摘要卡 / 色带 / 窗口统计。
 */
import {
  buildTrips,
  comparePasses,
  yuan,
  type PassComparison,
  type PurchaseAdvice,
  type RidePass,
  type TripOptions,
  type WindowSummary,
} from '../../core/commute-window.ts';

export interface WindowTableInput {
  /** 表所用程数，恒由窗口推导：2|D| + 2n */
  readonly rides: number;
  /** 单位：角（1/10 元），整数 */
  readonly workdayJiao: number;
  /** 单位：角（1/10 元），整数 */
  readonly nonWorkdayJiao: number;
  readonly comparison: PassComparison;
  readonly advice: PurchaseAdvice;
  readonly expiresOn: string;
}

export function segClassOf(kind: 'D' | 'Wk' | 'H'): string {
  return kind === 'D' ? 'seg-D' : kind === 'Wk' ? 'seg-Wk' : 'seg-H';
}

export function bandCellTitle(day: { date: string; kind: 'D' | 'Wk' | 'H'; holidayName?: string | null }): string {
  const text = day.kind === 'D' ? '上班'
    : day.kind === 'Wk' ? '周末'
      : day.holidayName ? `放假（${day.holidayName}）` : '放假';
  return `${day.date} ${text}`;
}

export function renderBand(container: Element, summary: WindowSummary): void {
  const cells = summary.days.map(day =>
    `<i class="${segClassOf(day.kind)}" title="${bandCellTitle(day)}"></i>`);
  container.innerHTML = cells.join('');
  container.setAttribute('aria-label', `30 天窗口色带：${daysText(summary)}`);
}

function daysText(summary: WindowSummary): string {
  return `上班 ${summary.workdays} 天 · 周末 ${summary.weekendDays} 天 · 放假 ${summary.holidays} 天`;
}

export function renderSummary(
  daysEl: Element,
  tripsEl: Element,
  summary: WindowSummary,
  weekendTrips: number,
  rides: number,
): void {
  daysEl.textContent = daysText(summary);
  tripsEl.textContent = `工作日通勤 ${summary.r0} 程 + 非工作日往返 ${2 * weekendTrips} 程 = 总计乘车 ${rides} 程`;
}

export function renderWindowCostTable(container: Element, input: WindowTableInput): string {
  const pw = input.workdayJiao / 10;
  const pn = input.nonWorkdayJiao / 10;
  const unit = pw === pn ? `${pw} 元/次` : `${pw} / ${pn} 元/次`;
  const body = input.comparison.rows.map(row => {
    const isBest = row.isBestSeq;
    const price = row.priceJiao / 10;
    const detail = row.key === 'gray' ? unit
      : row.gap > 0 ? `${price} 元 + ${row.gap} 次单程` : `${price} 元/30天`;
    const delta = row.seqJiao - input.comparison.minSeqJiao;
    const difference = isBest ? '最低' : `+¥ ${yuan(delta)}`;
    const average = input.rides > 0 ? `¥ ${(row.seqJiao / input.rides / 10).toFixed(1)}` : '¥ 0.0';
    return `<tr${isBest ? ' class="best"' : ''}><td>${row.label}`
      + (isBest ? '<span class="badge">最低</span>' : '')
      + `</td><td>${detail}</td><td class="cst">¥ ${yuan(row.seqJiao)}</td>`
      + `<td>${average}</td><td>${difference}</td></tr>`;
  }).join('');
  const html = '<table class="cost"><thead><tr><th>方案</th><th>单价</th><th>月成本</th><th>均次</th><th>对比最低</th></tr></thead><tbody>'
    + body + '</tbody></table>';
  container.innerHTML = html;
  return html;
}

export function renderBuyAdvice(container: Element, input: WindowTableInput): void {
  const advice = input.advice;
  const trips = `非工作日出行 ${advice.weekendTrips} 次 · 往返 ${2 * advice.weekendTrips} 程`;
  container.innerHTML = '<div class="bc-head" id="buyTripsS2s">' + trips + '</div>'
    + '<div class="bc-grid">'
    + `<div class="bc-cell bc-plan"><span class="bc-k">最优方案</span><span class="bc-v" id="buyPlanS2s">${advice.label}</span></div>`
    + `<div class="bc-cell bc-cost"><span class="bc-k">预计花费</span><span class="bc-v" id="buyCostS2s">¥${yuan(advice.costJiao)}</span></div>`
    + `<div class="bc-cell bc-avg"><span class="bc-k">均次</span><span class="bc-v" id="buyAvgS2s">¥${advice.avgYuan.toFixed(1)}</span></div>`
    + `<div class="bc-cell bc-cover"><span class="bc-k">覆盖·剩余</span><span class="bc-v" id="buyCoverS2s">${advice.coverText}</span></div>`
    + `<div class="bc-cell bc-expire"><span class="bc-k">到期日</span><span class="bc-v" id="buyExpireS2s">${input.expiresOn}</span></div>`
    + '</div>';
}

// ——— 全程最省档位提示（先验结论，不随当前输入值变化）———

const PLAN_LABELS: Record<string, string> = {
  gray: '不买卡',
  pass35: '35 次卡',
  pass45: '45 次卡',
  pass60: '60 次卡',
  pass90: '90 次卡',
};

export interface TripSegment {
  /** 方案标识：gray / pass35 / pass45 / pass60 / pass90 */
  readonly key: string;
  readonly from: number;
  readonly to: number;
}

/** 对 n = 0..|N| 逐个求最省方案，再把连续相同方案合并成段。 */
export function tripSegments(
  summary: WindowSummary,
  opts: TripOptions,
  passes: readonly RidePass[],
): TripSegment[] {
  const size = summary.nonWorkDates.length;
  const comparisons = Array.from({ length: size + 1 }, (_, k) =>
    comparePasses(buildTrips(summary, { ...opts, weekendTrips: k }), passes));
  const keys = comparisons.map((comparison, k) => {
    const winners = comparison.rows.filter(row => row.isBestSeq);
    if (winners.length <= 1) return (winners[0] ?? comparison.rows[0]).key;
    const neighbor = k < size ? k + 1 : k - 1;
    if (neighbor >= 0 && neighbor <= size) {
      const nextCosts = new Map(comparisons[neighbor].rows.map(row => [row.key, row.seqJiao]));
      let picked = winners[0];
      let pickedCost = nextCosts.get(picked.key) ?? Number.POSITIVE_INFINITY;
      for (const row of winners.slice(1)) {
        const cost = nextCosts.get(row.key) ?? Number.POSITIVE_INFINITY;
        if (cost < pickedCost) {
          picked = row;
          pickedCost = cost;
        }
      }
      return picked.key;
    }
    return winners[0].key;
  });
  const segments: TripSegment[] = [];
  keys.forEach((key, k) => {
    const last = segments[segments.length - 1];
    if (last && last.key === key) segments[segments.length - 1] = { ...last, to: k };
    else segments.push({ key, from: k, to: k });
  });
  return segments;
}

export function tripAdvice(
  summary: WindowSummary,
  opts: TripOptions,
  passes: readonly RidePass[],
): string {
  const size = summary.nonWorkDates.length;
  const parts = tripSegments(summary, opts, passes).map(segment => {
    const range = segment.from === segment.to ? `${segment.from} 次`
      : segment.from === 0 ? `${segment.to} 次以内`
        : segment.to === size ? `${segment.from} 次及以上`
          : `${segment.from}–${segment.to} 次`;
    return `${range}，${PLAN_LABELS[segment.key] ?? segment.key}最省`;
  });
  return `（${parts.join('；')}）`;
}
