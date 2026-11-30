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
  buildDecisionRows,
  decisionFootText,
  decisionSummaryText,
  renderBand,
  renderBuyAdvice,
  renderDecisionTable,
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

function tableFor(start = '2026-12-01', n = 0, opts = {}) {
  const context = setup(start, n, opts);
  return { ...context, table: buildDecisionRows(context.summary, context.tripOptions, PASSES) };
}

function syntheticSummary(size) {
  const days = Array.from({ length: size + 1 }, (_, index) => ({
    date: `2026-12-${String(index + 1).padStart(2, '0')}`,
    weekday: index % 7,
    kind: index === 0 ? 'D' : 'Wk',
    holidayName: null,
  }));
  return {
    days,
    workdays: 1,
    weekendDays: size,
    holidays: 0,
    nonWorkDates: days.slice(1).map(day => day.date),
    r0: 2,
    uncoveredDates: [],
  };
}

test('决策表渲染：切片行数、当前行、全量最低、八列与无字母术语', () => {
  const n3 = tableFor('2026-12-01', 3);
  const container = { innerHTML: '' };
  const html = renderDecisionTable(container, n3.table);
  assert.equal(container.innerHTML, html);
  const body = html.split('<tbody>')[1].split('</tbody>')[0];
  assert.equal((body.match(/<tr/g) ?? []).length, 5);
  assert.deepEqual([...body.matchAll(/<td class="kt-n">(\d+)<\/td>/g)].map(match => Number(match[1])), [1, 2, 3, 4, 5]);
  assert.equal((body.match(/<tr class="[^"]*cur[^"]*"/g) ?? []).length, 1);
  assert.ok(body.includes('aria-current="true"'));
  assert.equal((body.match(/<tr class="[^"]*best[^"]*"/g) ?? []).length, 0);
  assert.deepEqual([...html.matchAll(/<th[^>]*>([^<]+)<\/th>/g)].map(match => match[1]),
    ['非工作日出行次数', '乘车程数', '最优方案', '顺序口径成本', '最优口径成本', '差额', '与最低差', '覆盖·剩余']);
  assert.ok(html.includes('<th class="kt-diff col-diff">差额</th>'));
  assert.deepEqual([...body.matchAll(/<td class="cst kt-diff col-diff">([^<]+)<\/td>/g)].map(match => match[1]),
    ['¥ 0.0', '¥ 0.0', '¥ 0.0', '¥ 0.0', '¥ 0.0']);
  const text = html.replace(/<[^>]+>/g, ' ');
  assert.doesNotMatch(text, /[kK]/);

  const n0 = tableFor('2026-12-01', 0);
  const html0 = renderDecisionTable({ innerHTML: '' }, n0.table);
  assert.equal((html0.split('<tbody>')[1].split('</tbody>')[0].match(/<tr/g) ?? []).length, 3);
  assert.equal((html0.match(/<tr class="[^"]*best[^"]*"/g) ?? []).length, 1);
  assert.equal(n0.table.summaryText, '前后两次对比：非工作日出行 0–2 次');
  assert.ok(decisionFootText(n0.table).includes('0–8 次'));
  assert.ok(decisionFootText(n3.table).includes('¥210.0（0 次）'));

  const cheap = tableFor('2026-12-01', 1, { pn: 30 });
  const htmlCheap = renderDecisionTable({ innerHTML: '' }, cheap.table);
  assert.ok(htmlCheap.includes('<td class="cst kt-diff col-diff">¥ 3.0</td>'));
});

test('用例20 决策表切片（中间值）', () => {
  const { table } = tableFor('2026-12-01', 3);
  assert.deepEqual(table.rows.map(row => row.weekendTrips), [1, 2, 3, 4, 5]);
  assert.equal(table.from, 1);
  assert.equal(table.to, 5);
  assert.equal(table.summaryText, '前后两次对比：非工作日出行 1–5 次');
});

test('用例21 决策表切片（下边界）', () => {
  const low = tableFor('2026-12-01', 0).table;
  assert.deepEqual(low.rows.map(row => row.weekendTrips), [0, 1, 2]);
  assert.equal(low.from, 0);
  assert.equal(low.to, 2);
  const one = tableFor('2026-12-01', 1).table;
  assert.deepEqual(one.rows.map(row => row.weekendTrips), [0, 1, 2, 3]);
});

test('用例22 决策表切片（上边界）', () => {
  const high = tableFor('2026-12-01', 8).table;
  assert.deepEqual(high.rows.map(row => row.weekendTrips), [6, 7, 8]);
  assert.equal(high.from, 6);
  assert.equal(high.to, 8);
  const seven = tableFor('2026-12-01', 7).table;
  assert.deepEqual(seven.rows.map(row => row.weekendTrips), [5, 6, 7, 8]);
});

test('用例23 非工作日不足四天与非工作日为零的截断', () => {
  const short = buildDecisionRows(syntheticSummary(2), { workdayJiao: 60, nonWorkdayJiao: 60, weekendTrips: 0 }, PASSES);
  assert.deepEqual(short.rows.map(row => row.weekendTrips), [0, 1, 2]);
  assert.equal(short.to, 2);
  const shortEnd = buildDecisionRows(syntheticSummary(2), { workdayJiao: 60, nonWorkdayJiao: 60, weekendTrips: 2 }, PASSES);
  assert.deepEqual(shortEnd.rows.map(row => row.weekendTrips), [0, 1, 2]);
  const empty = buildDecisionRows(syntheticSummary(0), { workdayJiao: 60, nonWorkdayJiao: 60, weekendTrips: 0 }, PASSES);
  assert.equal(empty.summaryText, '前后两次对比：无非工作日出行');
  assert.equal(empty.rows.length, 1);
});

test('用例24 决策表数值与全量最低', () => {
  const { table } = tableFor();
  assert.equal(table.all.length, 9);
  assert.deepEqual(table.all.map(row => row.seqJiao), [2100, 2160, 2280, 2400, 2520, 2640, 2700, 2700, 2700]);
  assert.equal(table.globalMinJiao, 2100);
  assert.equal(table.all[0].isBest, true);
  assert.deepEqual(table.all.slice(1).map(row => row.isBest), Array(8).fill(false));
  assert.deepEqual(table.all.map(row => row.vsMinJiao), [0, 60, 180, 300, 420, 540, 600, 600, 600]);
  assert.equal(table.all[0].label, '计次票 45 次');
  assert.equal(table.all[6].label, '计次票 60 次');
});

test('用例25 全量最低不随当前次数变化', () => {
  assert.equal(tableFor('2026-12-01', 0).table.globalMinJiao, 2100);
  assert.equal(tableFor('2026-12-01', 8).table.globalMinJiao, 2100);
});

test('用例26 差额按被选方案自身口径，不跨方案相减', () => {
  assert.deepEqual(tableFor().table.all.map(row => row.diffJiao), Array(9).fill(0));
  const cheap = tableFor('2026-12-01', 1, { pn: 30 });
  assert.deepEqual(cheap.table.all.map(row => row.diffJiao), [0, 30, 90, 150, 210, 270, 0, 0, 0]);
  assert.equal(cheap.table.all[1].label, '计次票 45 次');
  assert.deepEqual([cheap.table.all[1].seqJiao, cheap.table.all[1].optJiao, cheap.table.all[1].diffJiao], [2160, 2130, 30]);
  assert.equal(cheap.table.all[6].label, '计次票 60 次');
  assert.deepEqual([cheap.table.all[6].seqJiao, cheap.table.all[6].optJiao, cheap.table.all[6].diffJiao], [2700, 2700, 0]);
  for (let n = 0; n <= cheap.table.all.length - 1; n++) {
    const comparison = comparePasses(buildTrips(cheap.summary, { ...cheap.tripOptions, weekendTrips: n }), PASSES);
    const picked = comparison.rows.find(row => row.isBestSeq) ?? comparison.rows[0];
    assert.equal(cheap.table.all[n].seqJiao, picked.seqJiao, `n=${n} 顺序口径`);
    assert.equal(cheap.table.all[n].optJiao, picked.optJiao, `n=${n} 取被选方案自身的最优口径`);
  }
});

test('用例27 全量最低可落在不买卡行', () => {
  const { table } = tableFor('2026-02-01');
  assert.equal(table.globalMinJiao, 1722);
  assert.equal(table.all[0].label, '不买卡（单程票 + 满额 9 折）');
  assert.equal(table.all[0].seqJiao, 1722);
  assert.equal(table.all[0].isBest, true);
});

test('用例28 覆盖文案与计次票余缺一致', () => {
  const { table } = tableFor();
  assert.equal(table.all[0].cover, '剩 1 次');
  assert.equal(table.all[5].cover, '缺 9 次');
  assert.equal(table.all[8].cover, '用满');
  for (let n = 0; n <= table.all.length - 1; n++) {
    const comparison = comparePasses(buildTrips(tableFor().summary, { workdayJiao: 60, nonWorkdayJiao: 60, weekendTrips: n }), PASSES);
    const picked = comparison.rows.find(row => row.isBestSeq) ?? comparison.rows[0];
    const cover = table.all[n].cover;
    assert.ok(cover === '—' || cover === '用满' || /^剩 \d+ 次$/.test(cover) || /^缺 \d+ 次$/.test(cover), `n=${n} 文案格式`);
    if (picked.key === 'gray') assert.equal(cover, '—');
    else if (picked.remain > 0) assert.equal(cover, `剩 ${picked.remain} 次`);
    else if (picked.gap > 0) assert.equal(cover, `缺 ${picked.gap} 次`);
    else assert.equal(cover, '用满');
  }
});

test('用例29 可见文案不含字母', () => {
  for (const [from, to] of [[0, 2], [1, 5], [6, 8]]) {
    assert.doesNotMatch(decisionSummaryText(from, to), /[kK]/);
  }
});
