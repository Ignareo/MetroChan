/**
 * 站到站窗口视图：只拼字符串、不读 DOM 状态。
 * 5 列成本表 / 摘要卡 / 色带 / 窗口统计；决策表复用同一套金额展示规则。
 */
import {
  buildTrips,
  clampWeekendTrips,
  comparePasses,
  isTie,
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

export function renderBand(container: Element, summary: WindowSummary, usedDates: ReadonlySet<string>): void {
  const cells = summary.days.map(day => {
    const used = day.kind !== 'D' && usedDates.has(day.date) ? ' used' : '';
    return `<i class="${segClassOf(day.kind)}${used}" title="${bandCellTitle(day)}"></i>`;
  });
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

// ——— 窗口式决策表 ———

export interface DecisionRow {
  readonly weekendTrips: number;
  readonly rides: number;
  readonly label: string;
  /** 单位：角（1/10 元），整数 */
  readonly seqJiao: number;
  /** 单位：角（1/10 元），整数；取被选方案自身的最优口径 */
  readonly optJiao: number;
  /** 单位：角（1/10 元），整数；同方案 seq − opt */
  readonly diffJiao: number;
  /** 单位：角（1/10 元），整数 */
  readonly vsMinJiao: number;
  readonly cover: string;
  readonly isCurrent: boolean;
  readonly isBest: boolean;
}

export interface DecisionTable {
  readonly rows: readonly DecisionRow[];
  readonly all: readonly DecisionRow[];
  /** 单位：角（1/10 元），整数 */
  readonly globalMinJiao: number;
  readonly from: number;
  readonly to: number;
  readonly summaryText: string;
}

export function decisionSummaryText(from: number, to: number): string {
  return from === to
    ? `前后两次对比：非工作日出行 ${from} 次`
    : `前后两次对比：非工作日出行 ${from}–${to} 次`;
}

function coverText(row: { key: string; used: number; remain: number; gap: number; rides: number }): string {
  if (row.key === 'gray') return '—';
  if (row.remain > 0) return `剩 ${row.remain} 次`;
  if (row.gap > 0) return `缺 ${row.gap} 次`;
  return row.used === row.rides ? '用满' : '—';
}

export function buildDecisionRows(
  summary: WindowSummary,
  opts: TripOptions,
  passes: readonly RidePass[],
): DecisionTable {
  const size = summary.nonWorkDates.length;
  const current = clampWeekendTrips(opts.weekendTrips, summary);
  const all: DecisionRow[] = [];
  for (let n = 0; n <= size; n++) {
    const comparison = comparePasses(buildTrips(summary, { ...opts, weekendTrips: n }), passes);
    const winners = comparison.rows.filter(row => row.isBestSeq);
    const picked = winners[0] ?? comparison.rows[0];
    all.push({
      weekendTrips: n,
      rides: comparison.rides,
      label: winners.map(row => row.label).join(' / '),
      seqJiao: picked.seqJiao,
      optJiao: picked.optJiao,
      diffJiao: picked.seqJiao - picked.optJiao,
      vsMinJiao: 0,
      cover: coverText(picked),
      isCurrent: n === current,
      isBest: false,
    });
  }
  const globalMinJiao = Math.min(...all.map(row => row.seqJiao));
  const filled = all.map(row => ({
    ...row,
    vsMinJiao: row.seqJiao - globalMinJiao,
    isBest: isTie(row.seqJiao, globalMinJiao),
  }));
  const from = Math.max(0, Math.min(current - 2, size));
  const to = Math.max(0, Math.min(current + 2, size));
  return {
    rows: filled.slice(from, to + 1),
    all: filled,
    globalMinJiao,
    from,
    to,
    summaryText: size === 0 ? '前后两次对比：无非工作日出行' : decisionSummaryText(from, to),
  };
}

/** 脚注全文（纯函数，便于单测；HTML 里只留占位模板）。 */
export function decisionFootText(table: DecisionTable): string {
  const last = table.all.length > 0 ? table.all.length - 1 : 0;
  const best = table.all.find(row => row.isBest) ?? table.all[0];
  return `「与最低差」以全部非工作日出行次数（0–${last} 次）中最低的顺序口径成本`
    + ` ¥${yuan(table.globalMinJiao)}（${best?.weekendTrips ?? 0} 次）为基准。`;
}

export function renderDecisionTable(container: Element, table: DecisionTable): string {
  let html: string;
  if (table.all.length <= 1) {
    html = '<p class="kt-empty">该窗口没有非工作日，无需对比。</p>';
  } else {
    const rows = table.rows.map(row => {
      const classes = [row.isCurrent ? 'cur' : '', row.isBest ? 'best' : ''].filter(Boolean).join(' ');
      const currentAria = row.isCurrent ? ' aria-current="true"' : '';
      const bestAria = row.isBest ? ' aria-label="全量最低"' : '';
      const versus = row.vsMinJiao === 0 ? '最低' : `+¥ ${yuan(row.vsMinJiao)}`;
      return `<tr${classes ? ` class="${classes}"` : ''}${currentAria}>`
        + `<td class="kt-n">${row.weekendTrips}</td>`
        + `<td class="kt-rides">${row.rides}</td>`
        + `<td class="kt-plan">${row.label}</td>`
        + `<td class="cst kt-seq">¥ ${yuan(row.seqJiao)}</td>`
        + `<td class="cst kt-opt"${bestAria}>¥ ${yuan(row.optJiao)}</td>`
        + '<td class="cst kt-diff col-diff">¥ ' + yuan(row.diffJiao) + '</td>'
        + `<td class="kt-vsmin">${versus}</td>`
        + `<td class="kt-cover">${row.cover}</td></tr>`;
    }).join('');
    html = '<table class="ktable"><thead><tr>'
      + '<th class="kt-n">非工作日出行次数</th><th class="kt-rides">乘车程数</th><th class="kt-plan">最优方案</th>'
      + '<th class="kt-seq">顺序口径成本</th><th class="kt-opt">最优口径成本</th>'
      + '<th class="kt-diff col-diff">差额</th><th class="kt-vsmin">与最低差</th><th class="kt-cover">覆盖·剩余</th>'
      + '</tr></thead><tbody>' + rows + '</tbody></table>';
  }
  container.innerHTML = html;

  const details = typeof container.closest === 'function' ? container.closest('details') : null;
  const summaryEl = details?.querySelector<HTMLElement>('summary')
    ?? (typeof document !== 'undefined' ? document.getElementById('kTableSummaryS2s') : null);
  if (summaryEl) summaryEl.textContent = table.summaryText;
  const footEl = details?.querySelector<HTMLElement>('.kt-foot')
    ?? (typeof document !== 'undefined' ? document.querySelector<HTMLElement>('#kTableS2s .kt-foot') : null);
  if (footEl) footEl.textContent = decisionFootText(table);
  return html;
}
