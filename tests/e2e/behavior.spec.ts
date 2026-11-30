import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { routeCases, type RouteCase, type RoutePlan } from '../fixtures/routes';

async function selectStation(page: Page, side: 'from' | 'to', station: string) {
  await page.locator(`#${side}Search`).fill(station);
  await page.locator(`#${side}Suggest`).getByText(station, { exact: true }).click();
}

async function selectDisneyPreset(page: Page) {
  await page.getByRole('button', { name: '人民广场 → 迪士尼', exact: true }).click();
  await expect(page.locator('#routeResult .jny-name')).toHaveText(['人民广场', '东方体育中心', '迪士尼']);
}

async function expectPlan(result: Locator, route: RouteCase, plan: RoutePlan) {
  await expect(result.locator('.jny-name')).toHaveText([route.from, ...plan.via, route.to]);
  await expect(result.locator('.jny-chip')).toHaveText(plan.lines);
  await expect(result.locator('.jny-hops')).toHaveText(plan.hops.map(hops => `${hops} 站`));
  await expect(result.locator('.fm-2')).toContainText(plan.summary);

  if (plan.firstLegStations) {
    const leg = result.getByRole('button', { name: /途经站/ }).first();
    const stations = leg.locator('.jny-stations');
    await expect(stations).toBeHidden();
    await leg.press('Enter');
    await expect(stations).toBeVisible();
    await expect(stations).toHaveText(plan.firstLegStations.join(' · '));
  }
}

for (const [kind, route] of Object.entries(routeCases)) {
  test(`${kind}: ${route.from} → ${route.to}`, async ({ page }) => {
    await page.goto('./');
    await selectStation(page, 'from', route.from);
    await selectStation(page, 'to', route.to);
    const result = page.locator('#routeResult');

    if (route.estimate) {
      const warning = page.getByRole('dialog', { name: '这一站对不在官方票价库中' });
      await expect(warning).toBeVisible();
      await warning.getByRole('button', { name: '我知道了' }).click();
      await expect(warning).toBeHidden();
      await expect(result.locator('.fare-foot')).toContainText(route.estimate);
    }

    for (const [index, plan] of route.plans.entries()) {
      if (index > 0) await result.getByRole('button', { name: plan.button!, exact: true }).click();
      await expectPlan(result, route, plan);
      await expect(result.locator('.fm-1')).toHaveText(route.estimate ? '官方库未收录这一站对' : '官方实测票价');
      await expect(result.locator('.fare-big')).toHaveText(route.estimate ? '—' : `${route.newFare}元`);
      await expect(result.locator('.cur .price')).toHaveText(`${route.oldFare}元`);
      await expect(result.locator('.final .price')).toHaveText(`${route.newFare}元`);
    }
    await expect(result.locator('.plan-btn')).toHaveText(route.plans.flatMap(plan => plan.button ? [plan.button] : []));
  });
}

async function setWeekendTrips(page: Page, count: number) {
  await page.locator('#weekendTripsS2s').evaluate((slider, value) => {
    const input = slider as HTMLInputElement;
    input.value = String(value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, count);
}

async function setFare(page: Page, selector: string, value: number) {
  await page.locator(selector).evaluate((input, fare) => {
    (input as HTMLInputElement).value = String(fare);
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

test('sharing includes optional station and window parameters and restores the view', async ({ page }) => {
  await page.goto('./');
  const directory = new URL(page.url());
  await selectDisneyPreset(page);
  await page.locator('#qrBtn').click();
  const dialog = page.getByRole('dialog', { name: '二维码分享' });
  const shareText = dialog.locator('.qr-url');
  await expect(dialog.getByRole('img', { name: '当前视图的分享二维码' })).toBeVisible();
  const shared = new URL(await shareText.innerText());
  expect(shared.origin).toBe(directory.origin);
  expect(shared.pathname).toBe(directory.pathname);
  expect(shared.hash).toBe('#s2s');
  expect(Object.fromEntries(shared.searchParams)).toEqual({
    from: '人民广场', to: '迪士尼', s: '2026-12-01', k: '0', pw: '6', pn: '6', mk: '0', sat: '0', v: '2',
  });

  await dialog.getByRole('button', { name: '关闭' }).click();
  await page.locator('#shareWithParams').uncheck();
  await page.locator('#qrBtn').click();
  await expect(shareText).toHaveText(new URL('#s2s', directory).href);
  await dialog.getByRole('button', { name: '关闭' }).click();
  await page.locator('#shareWithParams').check();

  await page.goto(shared.href);
  await expect(page.locator('#fromSelPick button')).toHaveText('人民广场');
  await expect(page.locator('#toSelPick button')).toHaveText('迪士尼');
  await expect(page.locator('#ridesS2s')).toHaveCount(0);
  await expect(page.locator('#startDateLabelS2s')).toHaveText('2026-12-01');
  await expect(page.locator('#weekendTripsS2s')).toHaveValue('0');
  await expectPlan(page.locator('#routeResult'), routeCases.transfer, routeCases.transfer.plans[0]);
  const best = page.locator('#costTableS2s tr.best');
  await expect(best).toContainText('计次票 45 次');
  await expect(best.locator('td.cst')).toHaveText('¥ 210.0');
  await expect(best.getByRole('cell', { name: '最低', exact: true })).toBeVisible();
});

test('window block leads the s2s costbox and the fare row wraps on narrow screens', async ({ page }) => {
  await page.goto('./');
  const order = await page.locator('#panel-s2s .costbox').evaluate(box =>
    Array.from(box.children).map(child => child.id || child.className));
  expect(order.slice(0, 3)).toEqual(['commuteWindowS2s', 'buyAdviceS2s', 'costTableS2s']);

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const centers = await page.locator('.win-fare-row > *').evaluateAll(elements =>
      elements.filter(element => !element.hasAttribute('hidden'))
        .map(element => {
          const box = element.getBoundingClientRect();
          return Math.round(box.top + box.height / 2);
        }));
    if (width === 390) expect(new Set(centers).size, 'fare row wraps at 390px').toBeGreaterThan(1);
    else expect(new Set(centers).size, 'fare row stays on one line at 1440px').toBe(1);
  }

  await page.getByRole('button', { name: '按乘距', exact: true }).click();
  await expect(page.locator('#panel-dist .cost-inputs')).toBeVisible();
});

test('hearing fares are opt-in and stay in sync across station and distance tabs', async ({ page }) => {
  await page.goto('./');
  await selectDisneyPreset(page);
  const stationPrices = page.locator('#routeResult .card .price');
  const stationToggle = page.locator('#showHearingS2s');
  await expect(stationToggle).not.toBeChecked();
  await expect(stationPrices).toHaveText(['5元', '8元']);
  await stationToggle.check();
  await expect(stationPrices).toHaveText(['5元', '8元', '8元', '7元']);

  await page.getByRole('button', { name: '按乘距', exact: true }).click();
  await expect(page).toHaveURL(/#dist$/);
  const distance = page.locator('#panel-dist');
  const distanceToggle = distance.getByRole('checkbox', { name: /显示听证/ });
  await expect(distanceToggle).toBeChecked();
  await distance.getByRole('button', { name: '长 50km', exact: true }).click();
  await expect(distance.locator('.card .price')).toHaveText(['8元', '10元', '11元', '10元']);
  await distanceToggle.uncheck();
  await expect(distance.locator('.card .price')).toHaveText(['8元', '10元']);
  await page.getByRole('button', { name: '站到站', exact: true }).click();
  await expect(stationToggle).not.toBeChecked();
  await expect(stationPrices).toHaveText(['5元', '8元']);
});

test('city deep links restore distance; tab navigation updates the visible view and hash', async ({ page }) => {
  await page.goto('./?km=30#cities');
  const cities = page.locator('#panel-cities');
  await expect(cities).toBeVisible();
  await expect(cities.getByRole('spinbutton')).toHaveValue('30');
  const beijing = cities.locator('#cityPrices .cp-chip').filter({ hasText: '北京' });
  await expect(beijing.locator('.cp-fare')).toHaveText('6 元');
  const legend = cities.getByRole('button', { name: /^北京，/ });
  await legend.press('Enter');
  await expect(beijing).toBeHidden();
  await legend.press('Enter');
  await expect(beijing).toBeVisible();

  await page.getByRole('button', { name: '改版详情', exact: true }).click();
  await expect(page).toHaveURL(/#change$/);
  await expect(cities).toBeHidden();
  await expect(page.getByRole('heading', { name: /新票价：一页看完/ })).toBeVisible();
  await page.getByRole('button', { name: '站到站', exact: true }).click();
  await expect(page).toHaveURL(url => url.hash === '');
  await expect(page.locator('#panel-s2s')).toBeVisible();
});

test('route map identifies the interchange and reveals intermediate stops on demand', async ({ page }) => {
  await page.goto('./');
  await selectDisneyPreset(page);
  const result = page.locator('#routeResult');
  const map = result.getByRole('img', { name: /高亮 人民广场 至 迪士尼/ });
  await expect(map.locator('text')).toHaveText(['人民广场', '东方体育中心', '迪士尼']);
  await map.locator('circle.inter').filter({ hasText: '东方体育中心' }).click();
  await expect(result.locator('.map-tip.on')).toHaveText('东方体育中心');
  await result.getByRole('button', { name: '放大线路图' }).click();

  const viewer = page.locator('.mapv');
  const midToggle = viewer.getByRole('button', { name: '显示沿途站点' });
  const intermediate = viewer.locator('.mids circle').filter({ hasText: '大世界' });
  await expect(midToggle).toHaveAttribute('aria-pressed', 'false');
  await expect(intermediate).toBeHidden();
  await midToggle.click();
  await expect(intermediate).toBeVisible();
  await midToggle.click();
  await expect(intermediate).toBeHidden();
  await viewer.getByRole('button', { name: '关闭' }).click();
  await expect(viewer).toBeHidden();
  await expect(map).toBeVisible();
});

// —— 窗口语义 e2e（§7.3 用例 1–14）——

test('默认窗口表：30 格色带、22/8/0 分桶、45 次卡最低', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('#windowDaysS2s')).toHaveText('上班 22 天 · 周末 8 天 · 放假 0 天');
  await expect(page.locator('#windowTripsS2s')).toContainText('44 程');
  await expect(page.locator('#calBandS2s i')).toHaveCount(30);
  await expect(page.locator('#calToastS2s')).toBeHidden();
  const best = page.locator('#costTableS2s tr.best');
  await expect(best).toContainText('计次票 45 次');
  await expect(best.locator('td.cst')).toHaveText('¥ 210.0');
  await expect(best.getByRole('cell', { name: '最低', exact: true })).toBeVisible();
});

test('非工作日出行次数切到 8：60 程由 60 次卡最低，45 次卡 ¥300.0', async ({ page }) => {
  await page.goto('./');
  await setWeekendTrips(page, 8);
  await expect(page.locator('#windowTripsS2s')).toContainText('60 程');
  const best = page.locator('#costTableS2s tr.best');
  await expect(best).toContainText('计次票 60 次');
  await expect(best.locator('td.cst')).toHaveText('¥ 270.0');
  const pass45 = page.locator('#costTableS2s tr').filter({ hasText: '计次票 45 次' });
  await expect(pass45.locator('td.cst')).toHaveText('¥ 300.0');
});

test('跨月分桶：2026-02-01 不买卡 ¥172.2 而不是整窗单桶 ¥171.0', async ({ page }) => {
  await page.goto('./?s=2026-02-01&k=0&pw=6&pn=6&mk=0&sat=0&v=2#s2s');
  const gray = page.locator('#costTableS2s tr').filter({ hasText: '不买卡' });
  await expect(gray.locator('td.cst')).toHaveText('¥ 172.2');
  await expect(gray.locator('td.cst')).not.toHaveText('¥ 171.0');
});

test('起始日越界拦截与最晚合法日 2027-12-02', async ({ page }) => {
  await page.goto('./?s=2027-12-03&k=0&pw=6&pn=6&mk=0&sat=0&v=2#s2s');
  await expect(page.locator('#startDateLabelS2s')).toHaveText('2026-12-01');
  await expect(page.locator('#calToastS2s')).toBeVisible();
  await expect(page.locator('#calToastS2s')).toContainText('越界');
  await page.goto('./?s=2027-12-02&k=0&pw=6&pn=6&mk=0&sat=0&v=2#s2s');
  await expect(page.locator('#startDateLabelS2s')).toHaveText('2027-12-02');
  await expect(page.locator('#calToastS2s')).toBeHidden();
});

test('日历键盘：右键焦点 +1 天，Escape 关闭并把焦点还给按钮', async ({ page }) => {
  await page.goto('./');
  await page.locator('#startDateBtnS2s').click();
  await expect(page.locator('#startDatePopS2s')).toBeVisible();
  await expect(page.locator('#startDateBtnS2s')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#startDateGridS2s button[data-date="2026-12-01"]')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#startDateGridS2s button[data-date="2026-12-02"]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#startDatePopS2s')).toBeHidden();
  await expect(page.locator('#startDateBtnS2s')).toBeFocused();
});

test('分享往返：窗口参数集合与恢复后的日期/次数/票价/开关', async ({ page }) => {
  await page.goto('./');
  await selectDisneyPreset(page);
  await page.locator('#startDateS2s').evaluate(input => {
    (input as HTMLInputElement).value = '2026-02-01';
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(page.locator('#startDateLabelS2s')).toHaveText('2026-02-01');
  await setWeekendTrips(page, 6);
  await setFare(page, '#workdayFareS2s', 7);
  await page.locator('#saturdayModeS2s').check();
  await page.locator('#makeupModeS2s').check();

  await page.locator('#qrBtn').click();
  const dialog = page.getByRole('dialog', { name: '二维码分享' });
  const shared = new URL(await dialog.locator('.qr-url').innerText());
  expect(shared.hash).toBe('#s2s');
  expect(Object.fromEntries(shared.searchParams)).toEqual({
    from: '人民广场', to: '迪士尼', s: '2026-02-01', k: '6', pw: '7', pn: '6', mk: '1', sat: '1', v: '2',
  });
  expect([...shared.searchParams.keys()]).toEqual(['from', 'to', 's', 'k', 'pw', 'pn', 'mk', 'sat', 'v']);
  await dialog.getByRole('button', { name: '关闭' }).click();

  await page.goto(shared.href);
  await expect(page.locator('#startDateLabelS2s')).toHaveText('2026-02-01');
  await expect(page.locator('#weekendTripsS2s')).toHaveValue('6');
  await expect(page.locator('#workdayFareS2s')).toHaveValue('7');
  await expect(page.locator('#saturdayModeS2s')).toBeChecked();
  await expect(page.locator('#makeupModeS2s')).toBeChecked();
});

test('v 校验：v=1 或缺 v 时忽略窗口参数并提示版本不受支持', async ({ page }) => {
  await page.goto('./?s=2026-02-01&v=1#s2s');
  await expect(page.locator('#startDateLabelS2s')).toHaveText('2026-12-01');
  await expect(page.locator('#calToastS2s')).toBeVisible();
  await expect(page.locator('#calToastS2s')).toContainText('版本不受支持');
  await page.goto('./?s=2026-02-01#s2s');
  await expect(page.locator('#startDateLabelS2s')).toHaveText('2026-12-01');
  await expect(page.locator('#calToastS2s')).toContainText('版本不受支持');
});

test('旧 rides 参数无 v 也提示，且次数仍由窗口推导', async ({ page }) => {
  const from = encodeURIComponent('人民广场');
  const to = encodeURIComponent('徐家汇');
  await page.goto(`./?from=${from}&to=${to}&rides=52#s2s`);
  await expect(page.locator('#ridesS2s')).toHaveCount(0);
  await expect(page.locator('#windowTripsS2s')).toContainText('44 程');
  await expect(page.locator('#calToastS2s')).toContainText('rides=52 已不再支持');
});

test('决策表默认收起，摘要文案为 0–2 次', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('#kTableS2s')).not.toHaveAttribute('open', '');
  await expect(page.locator('#kTableBodyS2s')).toBeHidden();
  await expect(page.locator('#kTableSummaryS2s')).toHaveText('前后两次对比：非工作日出行 0–2 次');
});

test('决策表展开行数随次数变化：3 → 5 → 3 行并同步摘要', async ({ page }) => {
  await page.goto('./');
  await page.locator('#kTableSummaryS2s').click();
  await expect(page.locator('#kTableS2s')).toHaveAttribute('open', '');
  await expect(page.locator('#kTableBodyS2s tbody tr')).toHaveCount(3);

  await setWeekendTrips(page, 3);
  await expect(page.locator('#kTableBodyS2s tbody tr')).toHaveCount(5);
  await expect(page.locator('#kTableBodyS2s tbody tr td.kt-n')).toHaveText(['1', '2', '3', '4', '5']);
  await expect(page.locator('#kTableSummaryS2s')).toHaveText('前后两次对比：非工作日出行 1–5 次');

  await setWeekendTrips(page, 8);
  await expect(page.locator('#kTableBodyS2s tbody tr')).toHaveCount(3);
  await expect(page.locator('#kTableBodyS2s tbody tr td.kt-n')).toHaveText(['6', '7', '8']);
  await expect(page.locator('#kTableSummaryS2s')).toHaveText('前后两次对比：非工作日出行 6–8 次');
});

test('决策表 cur / best：切片外全量最低行不补 best，脚注给出全量基准', async ({ page }) => {
  await page.goto('./');
  await page.locator('#kTableSummaryS2s').click();
  const cur = page.locator('#kTableBodyS2s tr.cur');
  await expect(cur.locator('td.kt-n')).toHaveText('0');
  await expect(cur).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('#kTableBodyS2s tr.best')).toHaveCount(1);
  await expect(page.locator('#kTableBodyS2s tr.best td.cst').first()).toHaveText('¥ 210.0');

  await setWeekendTrips(page, 3);
  await expect(page.locator('#kTableBodyS2s tr.cur td.kt-n')).toHaveText('3');
  await expect(page.locator('#kTableBodyS2s tr.best')).toHaveCount(0);
  await expect(page.locator('#kTableS2s .kt-foot')).toContainText('¥210.0（0 次）');
});

test('摘要卡六字段联动：默认 45 卡 ¥210.0，次数 3 时 ¥240.0 且缺 5 程', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('#buyTripsS2s')).toHaveText('非工作日出行 0 次 · 往返 0 程');
  await expect(page.locator('#buyPlanS2s')).toHaveText('计次票 45 次');
  await expect(page.locator('#buyCostS2s')).toHaveText('¥210.0');
  await expect(page.locator('#buyAvgS2s')).toHaveText('¥4.8');
  await expect(page.locator('#buyCoverS2s')).toContainText('已覆盖 44 / 45 程 · 规划剩余 1 次');
  await expect(page.locator('#buyExpireS2s')).toHaveText('2026-12-30');

  await setWeekendTrips(page, 3);
  await expect(page.locator('#buyCostS2s')).toHaveText('¥240.0');
  await expect(page.locator('#buyCoverS2s')).toContainText('还差 5 程不覆盖');
});

test('用户可见文案无字母 k，次数 label 严格匹配', async ({ page }) => {
  await page.goto('./');
  const all = await page.locator('#commuteWindowS2s, #buyAdviceS2s, #costTableS2s, #kTableS2s')
    .evaluateAll(elements => elements.map(element => (element as HTMLElement).innerText).join('\n'));
  expect(all).not.toMatch(/[kK]/);
  await expect(page.locator('label[for="weekendTripsS2s"]'))
    .toHaveText('非工作日出行次数（周末 8 天 · 放假 0 天）');
});

test('纯窗口链接无 from/to：生效且不切 tab、不报错', async ({ page }) => {
  await page.goto('./?s=2026-02-01&v=2#s2s');
  await expect(page.locator('#startDateLabelS2s')).toHaveText('2026-02-01');
  await expect(page.locator('#windowDaysS2s')).toHaveText('上班 15 天 · 周末 6 天 · 放假 9 天');
  await expect(page.locator('#windowTripsS2s')).toContainText('30 程');
  await expect(page.locator('#calToastS2s')).toBeHidden();
  await expect(page.locator('#fromSelPick button')).toHaveText('人民广场');
  await expect(page.locator('#toSelPick button')).toHaveText('徐家汇');
});
