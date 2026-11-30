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
  tripAdvice,
  tripSegments,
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

test('色带 30 格、周末格计数、标题与无障碍文案（不随出行次数变化）', () => {
  const { summary } = setup('2026-12-01', 2);
  const container = { innerHTML: '', setAttribute(name, value) { this[name] = value; } };
  renderBand(container, summary);
  assert.equal((container.innerHTML.match(/<i /g) ?? []).length, 30);
  assert.equal((container.innerHTML.match(/seg-Wk/g) ?? []).length, 8);
  assert.doesNotMatch(container.innerHTML, /used/);
  assert.equal(container['aria-label'], '30 天窗口色带：上班 22 天 · 周末 8 天 · 放假 0 天');
  assert.equal(bandCellTitle({ date: '2026-02-17', kind: 'H', holidayName: '春节' }), '2026-02-17 放假（春节）');
  assert.equal(bandCellTitle({ date: '2026-12-05', kind: 'Wk' }), '2026-12-05 周末');
  assert.equal(yuan(2100), '210.0');
});

test('票根 Hero：方案、价格、指标与节省额按窗口程数给出', () => {
  const { input } = setup();
  const container = { innerHTML: '' };
  renderBuyAdvice(container, input);
  assert.equal(container.innerHTML, [
    '<div class="stub-main">',
    '<span class="stub-kind">最优方案</span>',
    '<div class="stub-name" id="buyPlanS2s">计次票 45 次</div>',
    '<div class="stub-price"><span class="stub-cur">¥</span><span id="buyCostS2s">210.0</span><span class="stub-per">/月</span></div>',
    '<div class="stub-metrics" id="buyMetricsS2s">44 程/月 · 均次 ¥4.8 · 已覆盖 44 / 45 程 · 规划剩余 1 次</div>',
    '</div>',
    '<div class="stub-tear" aria-hidden="true"></div>',
    '<div class="stub-tail"><div class="stub-save" id="buySaveS2s">比不买卡省 <b>¥36.6</b></div></div>',
  ].join(''));
});

test('票根 Hero：不买卡最优时不出现负数节省', () => {
  const { input } = setup('2026-12-01', 0, { pw: 30, pn: 30 });
  const container = { innerHTML: '' };
  renderBuyAdvice(container, input);
  assert.ok(container.innerHTML.includes('id="buyPlanS2s">不买卡（单程票 + 满额 9 折）</div>'));
  assert.ok(container.innerHTML.includes('id="buySaveS2s">不买卡最省，无需购卡</div>'));
  assert.doesNotMatch(container.innerHTML, /−¥|-\d/);
});

function syntheticSummary(workdays, nonWorkDays) {
  const days = Array.from({ length: workdays + nonWorkDays }, (_, index) => ({
    date: `2026-12-${String(index + 1).padStart(2, '0')}`,
    weekday: index % 7,
    kind: index < workdays ? 'D' : 'Wk',
    holidayName: null,
  }));
  return {
    days,
    workdays,
    weekendDays: nonWorkDays,
    holidays: 0,
    nonWorkDates: days.slice(workdays).map(day => day.date),
    r0: workdays * 2,
    uncoveredDates: [],
  };
}

test('全程最省档位提示：默认窗口两段', () => {
  const { summary, tripOptions } = setup();
  assert.equal(tripAdvice(summary, tripOptions, PASSES),
    '非工作日出行 5 次以内，45 次卡最省；6 次及以上，60 次卡最省');
  assert.deepEqual(tripSegments(summary, tripOptions, PASSES), [
    { key: 'pass45', from: 0, to: 5 },
    { key: 'pass60', from: 6, to: 8 },
  ]);
});

test('全程最省档位提示：无非工作日单点', () => {
  const summary = syntheticSummary(22, 0);
  const opts = { workdayJiao: 60, nonWorkdayJiao: 60, weekendTrips: 0 };
  assert.equal(tripAdvice(summary, opts, PASSES), '非工作日出行 0 次，45 次卡最省');
});

test('全程最省档位提示：单段覆盖整个窗口', () => {
  const { summary } = setup();
  const opts = { workdayJiao: 30, nonWorkdayJiao: 30, weekendTrips: 0 };
  assert.equal(tripAdvice(summary, opts, PASSES), '非工作日出行 8 次以内，不买卡最省');
});

test('全程最省档位提示：合成窗口出现中间段', () => {
  const summary = syntheticSummary(11, 8);
  const opts = { workdayJiao: 80, nonWorkdayJiao: 110, weekendTrips: 0 };
  assert.deepEqual(tripSegments(summary, opts, PASSES), [
    { key: 'gray', from: 0, to: 1 },
    { key: 'pass35', from: 2, to: 7 },
    { key: 'pass45', from: 8, to: 8 },
  ]);
  assert.equal(tripAdvice(summary, opts, PASSES),
    '非工作日出行 1 次以内，不买卡最省；2–7 次，35 次卡最省；8 次，45 次卡最省');
});

test('全程最省档位提示：跨月窗口四段', () => {
  const summary = summarizeWindow(buildWindow('2026-02-01'), { saturdayWork: false, makeup: false });
  const opts = { workdayJiao: 60, nonWorkdayJiao: 60, weekendTrips: 0 };
  assert.equal(tripAdvice(summary, opts, PASSES),
    '非工作日出行 1 次以内，不买卡最省；2–4 次，35 次卡最省；5–12 次，45 次卡最省；13 次及以上，60 次卡最省');
});
