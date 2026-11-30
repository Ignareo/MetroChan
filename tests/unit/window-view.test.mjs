import assert from 'node:assert/strict';
import test from 'node:test';
import { PASSES } from '../../src/core/cost.ts';
import {
  advisePurchase,
  buildTrips,
  buildWindow,
  comparePasses,
  ridesForWindow,
  summarizeWindow,
  yuan,
} from '../../src/core/commute-window.ts';
import {
  bandCellTitle,
  renderBand,
  renderBuyAdvice,
  renderWindowCostTable,
} from '../../src/panels/s2s/window-view.ts';

function setup(start = '2026-12-01', n = 0, opts = {}) {
  const { pw = 60, pn = 60, sat = false, mk = false } = opts;
  const summary = summarizeWindow(buildWindow(start), { saturdayWork: sat, makeup: mk });
  const tripsN = Math.max(0, Math.min(n, summary.nonWorkDates.length));
  const rides = ridesForWindow(summary, tripsN);
  const tripOptions = { workdayJiao: pw, nonWorkdayJiao: pn, weekendTrips: tripsN };
  const trips = buildTrips(summary, tripOptions);
  const comparison = comparePasses(trips, PASSES);
  const advice = advisePurchase(comparison, summary, tripsN, start);
  return {
    summary, tripsN, rides, trips, tripOptions, comparison, advice,
    input: { rides, workdayJiao: pw, nonWorkdayJiao: pn, comparison, advice, expiresOn: advice.expiresOn },
  };
}

test('窗口成本表保留五列表头、行序、金额与徽标', () => {
  const { input } = setup();
  const container = { innerHTML: '' };
  const html = renderWindowCostTable(container, input);
  assert.equal(html, [
    '<table class="cost"><thead><tr><th>方案</th><th>单价</th><th>月成本</th><th>均次</th><th>对比最低</th></tr></thead><tbody>',
    '<tr><td>不买卡（单程票 + 满额 9 折）</td><td>6 元/次</td><td class="cst">¥ 246.6</td><td>¥ 5.6</td><td>+¥ 36.6</td></tr>',
    '<tr><td>计次票 35 次</td><td>190 元 + 9 次单程</td><td class="cst">¥ 244.0</td><td>¥ 5.5</td><td>+¥ 34.0</td></tr>',
    '<tr class="best"><td>计次票 45 次<span class="badge">最低</span></td><td>210 元/30天</td><td class="cst">¥ 210.0</td><td>¥ 4.8</td><td>最低</td></tr>',
    '<tr><td>计次票 60 次</td><td>270 元/30天</td><td class="cst">¥ 270.0</td><td>¥ 6.1</td><td>+¥ 60.0</td></tr>',
    '<tr><td>计次票 90 次</td><td>390 元/30天</td><td class="cst">¥ 390.0</td><td>¥ 8.9</td><td>+¥ 180.0</td></tr>',
    '</tbody></table>',
  ].join(''));
  assert.equal(container.innerHTML, html);
});

test('色带 30 格、周末与已用格计数、标题与无障碍文案', () => {
  const { summary, tripsN } = setup('2026-12-01', 2);
  const container = { innerHTML: '', setAttribute(name, value) { this[name] = value; } };
  renderBand(container, summary, new Set(summary.nonWorkDates.slice(0, tripsN)));
  assert.equal((container.innerHTML.match(/<i /g) ?? []).length, 30);
  assert.equal((container.innerHTML.match(/seg-Wk/g) ?? []).length, 8);
  assert.equal((container.innerHTML.match(/ used"/g) ?? []).length, 2);
  assert.equal(container['aria-label'], '30 天窗口色带：上班 22 天 · 周末 8 天 · 放假 0 天');
  assert.equal(bandCellTitle({ date: '2026-02-17', kind: 'H', holidayName: '春节' }), '2026-02-17 放假（春节）');
  assert.equal(bandCellTitle({ date: '2026-12-05', kind: 'Wk' }), '2026-12-05 周末');
  assert.equal(yuan(2100), '210.0');
});

test('摘要卡六个字段按窗口程数给出', () => {
  const { input } = setup();
  const container = { innerHTML: '' };
  renderBuyAdvice(container, input);
  assert.equal(container.innerHTML, [
    '<div class="bc-head" id="buyTripsS2s">非工作日出行 0 次 · 往返 0 程</div>',
    '<div class="bc-grid">',
    '<div class="bc-cell bc-plan"><span class="bc-k">最优方案</span><span class="bc-v" id="buyPlanS2s">计次票 45 次</span></div>',
    '<div class="bc-cell bc-cost"><span class="bc-k">预计花费</span><span class="bc-v" id="buyCostS2s">¥210.0</span></div>',
    '<div class="bc-cell bc-avg"><span class="bc-k">均次</span><span class="bc-v" id="buyAvgS2s">¥4.8</span></div>',
    '<div class="bc-cell bc-cover"><span class="bc-k">覆盖·剩余</span><span class="bc-v" id="buyCoverS2s">已覆盖 44 / 45 程 · 规划剩余 1 次</span></div>',
    '<div class="bc-cell bc-expire"><span class="bc-k">到期日</span><span class="bc-v" id="buyExpireS2s">2026-12-30</span></div>',
    '</div>',
  ].join(''));
});
