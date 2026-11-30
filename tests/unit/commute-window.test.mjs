import assert from 'node:assert/strict';
import test from 'node:test';
import { DISCOUNT_THRESHOLDS, PASSES } from '../../src/core/cost.ts';
import { fareFinal } from '../../src/core/fares.ts';
import {
  DISCOUNT_THRESHOLD_JIAO,
  buildWindow,
  checkWindow,
  windowEnd,
  classifyDay,
  summarizeWindow,
  ridesForWindow,
  clampWeekendTrips,
  buildTrips,
  splitByMonth,
  discountForMonth,
  grayTotal,
  comparePasses,
  advisePurchase,
  isTie,
  yuan,
  clampFare,
} from '../../src/core/commute-window.ts';
import {
  HOLIDAY_DATA,
  coveredYears,
  coveredByData,
  isHoliday,
  isMakeupDay,
  holidayLabel,
} from '../../src/core/holidays.ts';

function setup(start = '2026-12-01', k = 0, opts = {}) {
  const { pw = 60, pn = 60, saturdayWork = false, makeup = false } = opts;
  const days = buildWindow(start);
  const summary = summarizeWindow(days, { saturdayWork, makeup });
  const trips = buildTrips(summary, { workdayJiao: pw, nonWorkdayJiao: pn, weekendTrips: k });
  const comparison = comparePasses(trips, PASSES);
  return { days, summary, trips, comparison };
}

const seqOf = (comparison, key) => comparison.rows.find(row => row.key === key).seqJiao;

test('用例1 窗口含首日与跨月跨年', () => {
  const window = buildWindow('2026-12-01');
  assert.equal(window.length, 30);
  assert.equal(window[0].date, '2026-12-01');
  assert.equal(window[29].date, '2026-12-30');
  assert.equal(buildWindow('2026-12-20')[29].date, '2027-01-18');
  assert.equal(buildWindow('2026-02-01')[29].date, '2026-03-02');
});

test('用例2 日期域边界', () => {
  assert.equal(checkWindow('2027-12-02'), true);
  assert.equal(checkWindow('2027-12-03'), false);
  assert.equal(checkWindow('2025-12-31'), false);
  assert.equal(windowEnd('2027-12-02'), '2027-12-31');
});

test('用例3 放假区间优先于一切', () => {
  assert.equal(classifyDay({ date: '2026-02-17', weekday: 2 }, { saturdayWork: false, makeup: false }), 'H');
  assert.equal(classifyDay({ date: '2027-02-06', weekday: 6 }, { saturdayWork: true, makeup: false }), 'H');
});

test('用例4 周六上班优先于补班', () => {
  const day = { date: '2026-02-14', weekday: 6 }; // 既是补班日又是周六
  assert.equal(classifyDay(day, { saturdayWork: true, makeup: false }), 'D');
  assert.equal(classifyDay(day, { saturdayWork: false, makeup: true }), 'D');
  assert.equal(classifyDay(day, { saturdayWork: false, makeup: false }), 'Wk');
});

test('用例5 补班日与周日', () => {
  const day = { date: '2026-01-04', weekday: 0 };
  assert.equal(classifyDay(day, { saturdayWork: false, makeup: true }), 'D');
  assert.equal(classifyDay(day, { saturdayWork: false, makeup: false }), 'Wk');
});

test('用例6 三段互斥完备', () => {
  const { summary } = setup();
  assert.equal(summary.workdays + summary.weekendDays + summary.holidays, 30);
  assert.equal(summary.workdays, 22);
  assert.equal(summary.weekendDays, 8);
  assert.equal(summary.holidays, 0);
  assert.equal(summary.r0, 44);
  assert.equal(summary.nonWorkDates.length, 8);
});

test('用例7 次数推导', () => {
  const { summary } = setup();
  assert.equal(ridesForWindow(summary, 0), 44);
  assert.equal(ridesForWindow(summary, 8), 60);
  assert.equal(ridesForWindow(summary, 99), 60);
  assert.equal(clampWeekendTrips(99, summary), 8);
  for (let k = 0; k <= 8; k++) assert.equal(ridesForWindow(summary, k) % 2, 0, `k=${k}`);
});

test('用例8 样例 A k=0', () => {
  const { trips, comparison } = setup('2026-12-01', 0);
  assert.equal(trips.length, 44);
  assert.equal(grayTotal(trips), 2466);
  assert.equal(seqOf(comparison, 'pass35'), 2440);
  assert.equal(seqOf(comparison, 'pass45'), 2100);
  assert.equal(seqOf(comparison, 'pass60'), 2700);
  assert.equal(seqOf(comparison, 'pass90'), 3900);
  assert.equal(comparison.bestSeq.key, 'pass45');
});

test('用例9 样例 A k=8', () => {
  const { trips, comparison } = setup('2026-12-01', 8);
  assert.equal(trips.length, 60);
  assert.equal(comparison.bestSeq.key, 'pass60');
  assert.equal(comparison.bestSeq.seqJiao, 2700);
});

test('用例10 跨月 9 折分桶', () => {
  const { trips } = setup('2026-02-01', 0);
  assert.deepEqual([...splitByMonth(trips).entries()], [['2026-02', 1680], ['2026-03', 120]]);
  assert.equal(grayTotal(trips), 1722);
  assert.notEqual(grayTotal(trips), 1710); // 整窗单桶的错值
});

test('用例11 分桶取整与门槛来源', () => {
  assert.equal(discountForMonth(900), 900);
  assert.equal(discountForMonth(910), 909);
  assert.equal(discountForMonth(1000), 990);
  assert.equal(discountForMonth(1200), 1170);
  assert.equal(yuan(909), '90.9');
  assert.equal(yuan(1722), '172.2');
  assert.equal(yuan(2466), '246.6');
  assert.equal(DISCOUNT_THRESHOLD_JIAO, DISCOUNT_THRESHOLDS.final * 10);
  assert.equal(DISCOUNT_THRESHOLD_JIAO, 900);
});

test('用例12a 双口径翻转（行级 PassRow）', () => {
  const { trips, comparison } = setup('2026-12-01', 6, { pn: 30 }); // pn=3 元，R=56
  assert.equal(trips.length, 56);
  const pass45 = comparison.rows.find(row => row.key === 'pass45');
  assert.equal(pass45.seqJiao, 2760);
  assert.equal(pass45.optJiao, 2430);
  assert.equal(comparison.bestSeq.key, 'pass60');
  assert.equal(comparison.bestSeq.seqJiao, 2700);
  assert.equal(comparison.bestOpt.key, 'pass45');
  assert.equal(comparison.bestOpt.optJiao, 2430);
});

test('用例12b 购票建议 saving（当前最优方案级）', () => {
  const six = setup('2026-12-01', 6, { pn: 30 });
  const advice6 = advisePurchase(six.comparison, six.summary, 6, '2026-12-01');
  assert.equal(advice6.row.key, 'pass60');
  assert.equal(advice6.savingJiao, 0);

  const one = setup('2026-12-01', 1, { pn: 30 });
  const advice1 = advisePurchase(one.comparison, one.summary, 1, '2026-12-01');
  assert.equal(advice1.row.key, 'pass45');
  assert.equal(advice1.savingJiao, 30); // 不是 pass45 行自身的 330
});

test('用例13 并列容差', () => {
  assert.equal(isTie(2100, 2100), true);
  assert.equal(isTie(2100, 2101), false);
  const trips = [];
  for (let day = 1; day <= 20; day++) {
    const date = `2026-12-${String(day).padStart(2, '0')}`;
    for (let ride = 0; ride < 2; ride++) {
      trips.push({ date, fareJiao: trips.length < 35 ? 60 : 40 });
    }
  }
  assert.equal(grayTotal(trips), 2160); // 同一月桶：900 + (2300-900)×0.9
  const comparison = comparePasses(trips, PASSES);
  assert.equal(seqOf(comparison, 'pass35'), 2100);
  assert.equal(seqOf(comparison, 'pass45'), 2100);
  assert.equal(comparison.rows.filter(row => row.isBestSeq).length, 2);
});

test('用例14 90 卡永不最优', () => {
  for (const k of [0, 8]) {
    const { comparison } = setup('2026-12-01', k);
    assert.equal(comparison.rows.find(row => row.key === 'pass90').isBestSeq, false);
  }
});

test('用例15 计次票不吃 9 折', () => {
  const { comparison } = setup('2026-12-01', 0);
  assert.equal(seqOf(comparison, 'pass45'), 2100); // 误套 9 折会变 1890
  assert.equal(seqOf(comparison, 'pass35'), 1900 + 9 * 60);
});

test('用例16 k 取最早非工作日且同日两程相邻', () => {
  const { summary, trips } = setup('2026-12-01', 2, { pn: 30 });
  const dates = trips.map(trip => trip.date);
  assert.deepEqual([...new Set(trips.filter(trip => trip.fareJiao === 30).map(trip => trip.date))],
    summary.nonWorkDates.slice(0, 2));
  assert.deepEqual(dates, [...dates].sort()); // 按日期升序
  const firstUsed = summary.nonWorkDates[0];
  const index = dates.indexOf(firstUsed);
  assert.deepEqual([dates[index], dates[index + 1]], [firstUsed, firstUsed]);
});

test('用例17 节假日数据覆盖', () => {
  assert.deepEqual(coveredYears(), [2026, 2027]);
  assert.equal(HOLIDAY_DATA.from, '2026-01-01');
  assert.equal(HOLIDAY_DATA.to, '2027-12-31');
  assert.equal(coveredByData('2027-12-31'), true); // 末段假期 10-07 之后仍在覆盖域内
  assert.equal(coveredByData('2028-01-01'), false);
  assert.equal(coveredByData('2025-12-31'), false);
  assert.equal(isHoliday('2027-06-09'), true);
  assert.equal(isMakeupDay('2027-10-09'), true);
  assert.equal(holidayLabel('2026-10-02'), '国庆');
});

test('用例18 D4 降级与覆盖边界', () => {
  const inDomain = summarizeWindow(buildWindow('2027-12-02'), { saturdayWork: false, makeup: false });
  assert.equal(inDomain.uncoveredDates.length, 0);
  const outDomain = summarizeWindow(buildWindow('2028-01-01'), { saturdayWork: false, makeup: false });
  assert.equal(outDomain.uncoveredDates.length, 30);
  assert.equal(classifyDay({ date: '2028-01-01', weekday: 6 }, { saturdayWork: false, makeup: true }), 'Wk');
});

test('用例19 参考价夹取', () => {
  assert.equal(fareFinal(4), 3);
  assert.equal(fareFinal(25.841), 8);
  assert.equal(fareFinal(50), 10);
  assert.equal(fareFinal(126), 16);
  assert.equal(clampFare(16), 15);
  assert.equal(clampFare(1), 3);
});

test('用例30 卡价元→角换算', () => {
  assert.deepEqual(PASSES.map(pass => pass.price), [190, 210, 270, 390]);
  const { comparison } = setup();
  const rows = comparison.rows.filter(row => row.key !== 'gray');
  assert.deepEqual(rows.map(row => row.priceJiao), [1900, 2100, 2700, 3900]);
  PASSES.forEach((pass, index) => assert.equal(rows[index].priceJiao, pass.price * 10));
});
