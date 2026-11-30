/**
 * 站到站窗口视图：只拼字符串、不读 DOM 状态。
 * 5 列成本表 / 摘要卡 / 色带 / 窗口统计；决策表复用同一套金额展示规则。
 */
import { yuan, type PassComparison, type PurchaseAdvice, type WindowSummary } from '../../core/commute-window.ts';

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
