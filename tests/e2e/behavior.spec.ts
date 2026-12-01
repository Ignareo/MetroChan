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
  await page.locator('#weekendTripsS2s').fill(String(count));
}

async function setFare(page: Page, selector: string, value: number) {
  await page.locator(selector).evaluate((input, fare) => {
    (input as HTMLInputElement).value = String(fare);
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

async function gotoCost(page: Page, search = ''): Promise<void> {
  await page.goto(`./${search}#cost`);
}

async function openCompare(page: Page): Promise<void> {
  await page.locator('#compareFoldS2s > summary').click();
}

async function selectPresetOnCost(page: Page): Promise<void> {
  await page.locator('.tab[data-tab="s2s"]').click();
  await selectDisneyPreset(page);
  await page.locator('.tab[data-tab="cost"]').click();
}

test('sharing includes optional station and window parameters and restores the view', async ({ page }) => {
  await gotoCost(page);
  const directory = new URL(page.url());
  await selectPresetOnCost(page);
  await page.locator('#qrBtn').click();
  const dialog = page.getByRole('dialog', { name: '二维码分享' });
  const shareText = dialog.locator('.qr-url');
  await expect(dialog.getByRole('img', { name: '当前视图的分享二维码' })).toBeVisible();
  const shared = new URL(await shareText.innerText());
  expect(shared.origin).toBe(directory.origin);
  expect(shared.pathname).toBe(directory.pathname);
  expect(shared.hash).toBe('#cost');
  expect(Object.fromEntries(shared.searchParams)).toEqual({
    from: '人民广场', to: '迪士尼', s: '2026-12-01', k: '0', pw: '6', pn: '6', mk: '0', sat: '0', v: '2',
  });

  await dialog.getByRole('button', { name: '关闭' }).click();
  await page.locator('#shareWithParams').uncheck();
  await page.locator('#qrBtn').click();
  await expect(shareText).toHaveText(new URL('#cost', directory).href);
  await dialog.getByRole('button', { name: '关闭' }).click();
  await page.locator('#shareWithParams').check();

  await page.goto(shared.href);
  await expect(page.locator('body')).toHaveAttribute('data-tab', 'cost');
  await expect(page.locator('#panel-cost')).toBeVisible();
  await expect(page.locator('#fromSelPick button')).toHaveText('人民广场');
  await expect(page.locator('#toSelPick button')).toHaveText('迪士尼');
  await expect(page.locator('#ridesS2s')).toHaveCount(0);
  await expect(page.locator('#startDateLabelS2s')).toHaveText('2026-12-01');
  await expect(page.locator('#weekendTripsS2s')).toHaveValue('0');
  await page.locator('.tab[data-tab="s2s"]').click();
  await expectPlan(page.locator('#routeResult'), routeCases.transfer, routeCases.transfer.plans[0]);
  await page.locator('.tab[data-tab="cost"]').click();
  await openCompare(page);
  const best = page.locator('#costTableS2s tr.best');
  await expect(best).toContainText('计次票 45 次');
  await expect(best.locator('td.cst')).toHaveText('¥ 210.0');
  await expect(best.getByRole('cell', { name: '最低', exact: true })).toBeVisible();
});

test('票根成本区顺序与参数区常显、两个折叠的初始状态', async ({ page }) => {
  await gotoCost(page);
  const order = await page.locator('#commuteCostS2s').evaluate(section =>
    Array.from(section.children).map(child => child.id || child.className));
  expect(order).toEqual([
    'commuteWindowS2s', 'buyAdviceS2s',
    'sceneLineS2s', 'compareFoldS2s', 'rulesFoldS2s',
  ]);
  await expect(page.locator('#paramsFoldS2s')).toHaveCount(0);
  await expect(page.locator('#commuteWindowS2s')).toBeVisible();
  await expect(page.locator('#commuteWindowS2s .field')).toHaveCount(6);
  await expect(page.locator('#commuteWindowS2s .field input')).toHaveCount(6);
  const positions = await page.locator('#commuteWindowS2s').evaluate(body => {
    const children = Array.from(body.children);
    return {
      band: children.findIndex(child => child.id === 'calBandS2s'),
      makeup: children.findIndex(child => child.querySelector('#makeupModeS2s') !== null),
    };
  });
  expect(positions.band, '色带紧跟在调休日字段之后').toBe(positions.makeup + 1);
  await expect(page.locator('#compareFoldS2s')).not.toHaveAttribute('open', '');
  await expect(page.locator('#rulesFoldS2s')).not.toHaveAttribute('open', '');

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const rows = await page.locator('#workdayFareS2s, #weekendFareS2s').evaluateAll(elements =>
      elements.map(element => Math.round(element.getBoundingClientRect().top)));
    expect(new Set(rows).size, `fare fields occupy separate rows at ${width}px`).toBe(2);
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
  await gotoCost(page);
  await expect(page.locator('#windowDaysTextS2s')).toHaveText('上班 22 天 · 周末 8 天 · 放假 0 天');
  await expect(page.locator('#sceneLineS2s')).toHaveText('2026-12-01 起 · 工作日通勤 44 程 · 非工作日 0 程');
  await expect(page.locator('#calBandS2s i')).toHaveCount(30);
  await expect(page.locator('#calBandS2s i.used')).toHaveCount(0);
  await expect(page.locator('#tripAdviceS2s'))
    .toHaveText('非工作日出行 5 次以内，45 次卡最省；6 次及以上，60 次卡最省');
  await expect(page.locator('#calToastS2s')).toBeHidden();
  await openCompare(page);
  const best = page.locator('#costTableS2s tr.best');
  await expect(best).toContainText('计次票 45 次');
  await expect(best.locator('td.cst')).toHaveText('¥ 210.0');
  await expect(best.getByRole('cell', { name: '最低', exact: true })).toBeVisible();
});

test('非工作日出行次数切到 8：60 程由 60 次卡最低，档位建议不变且色带不变', async ({ page }) => {
  await gotoCost(page);
  const advice = '非工作日出行 5 次以内，45 次卡最省；6 次及以上，60 次卡最省';
  await expect(page.locator('#tripAdviceS2s')).toHaveText(advice);
  const bandBefore = await page.locator('#calBandS2s').innerHTML();
  await setWeekendTrips(page, 8);
  await expect(page.locator('#weekendTripsS2s')).toHaveValue('8');
  await expect(page.locator('#buyMetricsS2s')).toContainText('60 程/月');
  await expect(page.locator('#tripAdviceS2s')).toHaveText(advice);
  await expect(page.locator('#calBandS2s i.used')).toHaveCount(0);
  expect(await page.locator('#calBandS2s').innerHTML(), '色带不随当前次数变化').toBe(bandBefore);
  const best = page.locator('#costTableS2s tr.best');
  await expect(best).toContainText('计次票 60 次');
  await expect(best.locator('td.cst')).toHaveText('¥ 270.0');
  const pass45 = page.locator('#costTableS2s tr').filter({ hasText: '计次票 45 次' });
  await expect(pass45.locator('td.cst')).toHaveText('¥ 300.0');
});

test('次数输入框越界 99 被 clamp 到窗口上限并有 toast', async ({ page }) => {
  await gotoCost(page);
  await setWeekendTrips(page, 99);
  await expect(page.locator('#weekendTripsS2s')).toHaveValue('8');
  await expect(page.locator('#calToastS2s')).toBeVisible();
  await expect(page.locator('#calToastS2s')).toContainText('非工作日出行次数已按窗口上限 8 收敛');
  await expect(page.locator('#calBandS2s i.used')).toHaveCount(0);
});

test('跨月分桶：2026-02-01 不买卡 ¥172.2 而不是整窗单桶 ¥171.0', async ({ page }) => {
  await gotoCost(page, '?s=2026-02-01&k=0&pw=6&pn=6&mk=0&sat=0&v=2');
  await expect(page.locator('#tripAdviceS2s')).toHaveText(
    '非工作日出行 1 次以内，不买卡最省；2–4 次，35 次卡最省；5–12 次，45 次卡最省；13 次及以上，60 次卡最省');
  const gray = page.locator('#costTableS2s tr').filter({ hasText: '不买卡' });
  await expect(gray.locator('td.cst')).toHaveText('¥ 172.2');
  await expect(gray.locator('td.cst')).not.toHaveText('¥ 171.0');
});

test('起始日越界拦截与最晚合法日 2027-12-02', async ({ page }) => {
  await gotoCost(page, '?s=2027-12-03&k=0&pw=6&pn=6&mk=0&sat=0&v=2');
  await expect(page.locator('#startDateLabelS2s')).toHaveText('2026-12-01');
  await expect(page.locator('#calToastS2s')).toBeVisible();
  await expect(page.locator('#calToastS2s')).toContainText('越界');
  await gotoCost(page, '?s=2027-12-02&k=0&pw=6&pn=6&mk=0&sat=0&v=2');
  await expect(page.locator('#startDateLabelS2s')).toHaveText('2027-12-02');
  await expect(page.locator('#calToastS2s')).toBeHidden();
});

test('日历键盘：右键焦点 +1 天，Escape 关闭并把焦点还给按钮', async ({ page }) => {
  await gotoCost(page);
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
  await gotoCost(page);
  await selectPresetOnCost(page);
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
  expect(shared.hash).toBe('#cost');
  expect(Object.fromEntries(shared.searchParams)).toEqual({
    from: '人民广场', to: '迪士尼', s: '2026-02-01', k: '6', pw: '7', pn: '6', mk: '1', sat: '1', v: '2',
  });
  expect([...shared.searchParams.keys()]).toEqual(['from', 'to', 's', 'k', 'pw', 'pn', 'mk', 'sat', 'v']);
  await dialog.getByRole('button', { name: '关闭' }).click();

  await page.goto(shared.href);
  await expect(page.locator('body')).toHaveAttribute('data-tab', 'cost');
  await expect(page.locator('#startDateLabelS2s')).toHaveText('2026-02-01');
  await expect(page.locator('#weekendTripsS2s')).toHaveValue('6');
  await expect(page.locator('#workdayFareS2s')).toHaveValue('7');
  await expect(page.locator('#saturdayModeS2s')).toBeChecked();
  await expect(page.locator('#makeupModeS2s')).toBeChecked();
});

test('v 校验：v=1 或缺 v 时忽略窗口参数并提示版本不受支持', async ({ page }) => {
  await gotoCost(page, '?s=2026-02-01&v=1');
  await expect(page.locator('#startDateLabelS2s')).toHaveText('2026-12-01');
  await expect(page.locator('#calToastS2s')).toBeVisible();
  await expect(page.locator('#calToastS2s')).toContainText('版本不受支持');
  await gotoCost(page, '?s=2026-02-01');
  await expect(page.locator('#startDateLabelS2s')).toHaveText('2026-12-01');
  await expect(page.locator('#calToastS2s')).toContainText('版本不受支持');
});

test('旧 rides 参数无 v 也提示，且次数仍由窗口推导', async ({ page }) => {
  const from = encodeURIComponent('人民广场');
  const to = encodeURIComponent('徐家汇');
  await gotoCost(page, `?from=${from}&to=${to}&rides=52`);
  await expect(page.locator('#ridesS2s')).toHaveCount(0);
  await expect(page.locator('#sceneLineS2s')).toContainText('工作日通勤 44 程');
  await expect(page.locator('#calToastS2s')).toContainText('rides=52 已不再支持');
  await expect(page.locator('#calToastS2s')).not.toContainText('版本不受支持');
});

test('票根摘要联动：默认 45 卡 210.0，次数 3 时 240.0 且缺 5 程', async ({ page }) => {
  await gotoCost(page);
  await expect(page.locator('#buyPlanS2s')).toHaveText('计次票 45 次');
  await expect(page.locator('.stub-cur')).toHaveText('¥');
  await expect(page.locator('#buyCostS2s')).toHaveText('210.0');
  await expect(page.locator('#buyMetricsS2s'))
    .toHaveText('44 程/月 · 均次 ¥4.8 · 已覆盖 44 / 45 程 · 规划剩余 1 次');
  await expect(page.locator('#buySaveS2s')).toHaveText('比不买卡省 ¥36.6');

  await setWeekendTrips(page, 3);
  await expect(page.locator('#buyCostS2s')).toHaveText('240.0');
  await expect(page.locator('#buyMetricsS2s')).toContainText('还差 5 程不覆盖');
});

test('用户可见文案无字母 k，次数 label 严格匹配', async ({ page }) => {
  await gotoCost(page);
  const all = await page.locator('#commuteWindowS2s, #buyAdviceS2s, #costTableS2s')
    .evaluateAll(elements => elements.map(element => (element as HTMLElement).innerText).join('\n'));
  expect(all).not.toMatch(/[kK]/);
  await expect(page.locator('label[for="weekendTripsS2s"]')).toHaveText('非工作日出行次数');
});

test('纯窗口链接无 from/to：生效且不切 tab、不报错', async ({ page }) => {
  await gotoCost(page, '?s=2026-02-01&v=2');
  await expect(page.locator('#startDateLabelS2s')).toHaveText('2026-02-01');
  await expect(page.locator('#windowDaysTextS2s')).toHaveText('上班 15 天 · 周末 6 天 · 放假 9 天');
  await expect(page.locator('#sceneLineS2s')).toContainText('工作日通勤 30 程');
  await expect(page.locator('#calToastS2s')).toBeHidden();
  await expect(page.locator('#fromSelPick button')).toHaveText('人民广场');
  await expect(page.locator('#toSelPick button')).toHaveText('徐家汇');
});

test('窄屏票价输入分两行、档位提示可见且无采用按钮与 ¥6 后缀', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoCost(page);
  const workday = await page.locator('#workdayFareS2s').boundingBox();
  const weekend = await page.locator('#weekendFareS2s').boundingBox();
  expect(workday).not.toBeNull();
  expect(weekend).not.toBeNull();
  expect(weekend!.y, '390px 下两个票价输入框分属两行').not.toBe(workday!.y);
  await expect(page.locator('#tripAdviceS2s')).toBeVisible();
  await expect(page.getByText('采用参考价', { exact: true })).toHaveCount(0);
  await expect(page.locator('#pwValS2s, #pnValS2s, #adoptRefS2s, #refRowS2s')).toHaveCount(0);
  await expect(page.locator('#commuteWindowS2s')).not.toContainText('¥');
  await expect(page.locator('#workdayFareS2s')).toHaveValue('6');
  await expect(page.locator('#weekendFareS2s')).toHaveValue('6');
  const width = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    inner: window.innerWidth,
  }));
  expect(width.scroll, '390px 视口无横向溢出').toBeLessThanOrEqual(width.inner);
});

test('起始日 info 气泡：hover 显示、移开和 Escape 隐藏并同步 aria-expanded', async ({ page }) => {
  await gotoCost(page);
  const info = page.locator('#startDateInfoS2s');
  const tip = page.locator('#startDateTipS2s');
  const text = '计次票自激活日起 30 个自然日有效，购买后须在 7 个自然日内手动激活。';
  await expect(info).toHaveAttribute('aria-expanded', 'false');
  await expect(tip).toBeHidden();

  await info.hover();
  await expect(tip).toBeVisible();
  await expect(tip).toHaveText(text);
  await expect(info).toHaveAttribute('aria-expanded', 'true');

  await page.locator('#calBandS2s').hover();
  await expect(tip).toBeHidden();
  await expect(info).toHaveAttribute('aria-expanded', 'false');

  await info.hover();
  await expect(tip).toBeVisible();
  await info.press('Escape');
  await expect(tip).toBeHidden();
  await expect(info).toHaveAttribute('aria-expanded', 'false');
});

test('起始日 info 气泡：Enter / Space 可反复开合', async ({ page }) => {
  await gotoCost(page);
  const info = page.locator('#startDateInfoS2s');
  const tip = page.locator('#startDateTipS2s');
  await info.focus();
  await expect(tip).toBeVisible();

  await info.press('Enter');
  await expect(tip).toBeHidden();
  await expect(info).toHaveAttribute('aria-expanded', 'false');

  await info.press('Enter');
  await expect(tip).toBeVisible();
  await expect(info).toHaveAttribute('aria-expanded', 'true');

  await info.press(' ');
  await expect(tip).toBeHidden();
  await expect(info).toHaveAttribute('aria-expanded', 'false');
});

test('两个折叠互不联动，方案对比表五列表头逐字正确', async ({ page }) => {
  await gotoCost(page);
  const compare = page.locator('#compareFoldS2s');
  const rules = page.locator('#rulesFoldS2s');
  await expect(compare).not.toHaveAttribute('open', '');
  await expect(rules).not.toHaveAttribute('open', '');
  await expect(page.locator('#commuteWindowS2s')).toBeVisible();

  await compare.locator('summary').click();
  await expect(compare).toHaveAttribute('open', '');
  await expect(rules).not.toHaveAttribute('open', '');
  await expect(page.locator('#commuteWindowS2s')).toBeVisible();
  await expect(page.locator('#costTableS2s thead th'))
    .toHaveText(['方案', '单价', '月成本', '均次', '对比最低']);

  await rules.locator('summary').click();
  await expect(rules).toHaveAttribute('open', '');
  await expect(compare).toHaveAttribute('open', '');
  await expect(page.locator('#commuteWindowS2s')).toBeVisible();
});

test('首列底色回归：best 行用 --red-bg，普通行首列与第二列同色', async ({ page }) => {
  await gotoCost(page);
  await openCompare(page);
  const colors = await page.evaluate(() => {
    const effective = (element: HTMLElement) => {
      for (let node: HTMLElement | null = element; node; node = node.parentElement) {
        const background = getComputedStyle(node).backgroundColor;
        if (background !== 'rgba(0, 0, 0, 0)' && background !== 'transparent') return background;
      }
      return 'rgba(0, 0, 0, 0)';
    };
    const bestFirst = document.querySelector('#costTableS2s tr.best td:first-child') as HTMLElement;
    const normalFirst = document.querySelector('#costTableS2s tbody tr:not(.best) td:first-child') as HTMLElement;
    const normalSecond = document.querySelector('#costTableS2s tbody tr:not(.best) td:nth-child(2)') as HTMLElement;
    const probe = document.createElement('div');
    probe.style.backgroundColor = 'var(--red-bg)';
    document.body.appendChild(probe);
    const redBg = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return {
      bestFirst: effective(bestFirst),
      normalFirst: effective(normalFirst),
      normalSecond: effective(normalSecond),
      redBg,
    };
  });
  expect(colors.bestFirst, 'best 行首列使用 --red-bg').toBe(colors.redBg);
  expect(colors.normalFirst, '普通行首列与第二列视觉底色一致').toBe(colors.normalSecond);
});

test('第 5 个 tab：计次票对比，切换后可见且分享参数可见', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('.tab')).toHaveCount(5);
  await expect(page.locator('.tab[data-tab="cost"]')).toHaveText('计次票对比');
  await expect(page.locator('#panel-s2s #commuteCostS2s')).toHaveCount(0);
  await page.locator('.tab[data-tab="cost"]').click();
  await expect(page.locator('body')).toHaveAttribute('data-tab', 'cost');
  await expect(page.locator('#panel-cost')).toBeVisible();
  await expect(page).toHaveURL(/#cost$/);
  await expect(page.locator('.share-opt')).toBeVisible();
  await expect(page.locator('#panel-cost .cost-head, #panel-cost .fold-hint')).toHaveCount(0);
  await expect(page.getByText('为什么是这张票', { exact: true })).toHaveCount(0);
  await expect(page.getByText('展开才出现', { exact: true })).toHaveCount(0);
});

test.describe('移动端起始日 info 气泡', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('tap 开合且页面无横向溢出', async ({ page }) => {
    await gotoCost(page);
    const info = page.locator('#startDateInfoS2s');
    const tip = page.locator('#startDateTipS2s');
    await expect(tip).toBeHidden();
    await info.tap();
    await expect(tip).toBeVisible();
    await expect(info).toHaveAttribute('aria-expanded', 'true');
    await info.tap();
    await expect(tip).toBeHidden();
    await expect(info).toHaveAttribute('aria-expanded', 'false');
    const width = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      inner: window.innerWidth,
    }));
    expect(width.scroll, '390px 视口无横向溢出').toBeLessThanOrEqual(width.inner);
  });
});
