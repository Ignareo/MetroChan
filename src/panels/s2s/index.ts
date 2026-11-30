import { PASSES } from '../../core/cost.ts';
import {
  DEFAULT_NONWORKDAY_JIAO,
  DEFAULT_START,
  DEFAULT_WORKDAY_JIAO,
  FARE_MAX,
  FARE_MIN,
  advisePurchase,
  buildTrips,
  buildWindow,
  checkWindow,
  clampWeekendTrips,
  comparePasses,
  ridesForWindow,
  summarizeWindow,
} from '../../core/commute-window.ts';
import { fareFinal } from '../../core/fares.ts';
import { onHearingChange } from '../../core/hearing';
import { graph, dijkstra, parseOfficialPath } from '../../core/route';
import { officialPair, loadGeometry } from '../../data/packed-assets';
import { createDatePicker } from '../../ui/date-picker.ts';
import { byId } from '../../ui/dom';
import { maybeShowS2sModal } from '../../ui/estimate-notice';
import { clearToast, showToast } from '../../ui/toast.ts';
import { createEndpoint } from './picker';
import { renderJourney, wireJourney } from './journey';
import { renderMapBox, wireMap, fitMapLabels } from './map';
import { estimateResult, priceCards } from './result';
import {
  renderBand,
  renderBuyAdvice,
  renderSummary,
  renderWindowCostTable,
  tripAdvice,
  type WindowTableInput,
} from './window-view.ts';

export interface WindowState {
  s: string;
  k: number;
  pw: number;
  pn: number;
  mk: boolean;
  sat: boolean;
}

export interface Stations {
  get(): { from: string; to: string };
  set(from: string, to: string): void;
  getWindow(): WindowState;
  applyWindow(state: Partial<WindowState>): void;
}

const DEFAULT_FARE = DEFAULT_WORKDAY_JIAO / 10;
const OUT_OF_RANGE = '起始日窗口必须完整落在 2026–2027（2027-12-02 为最晚）';

export function initStations(): Stations {
  const from = createEndpoint('from', '1号线', '人民广场');
  const to = createEndpoint('to', '1号线', '徐家汇');

  const startDateBtn = byId<HTMLButtonElement>('startDateBtnS2s');
  const startDatePop = byId('startDatePopS2s');
  const startDateInput = byId<HTMLInputElement>('startDateS2s');
  const infoBtn = byId<HTMLButtonElement>('startDateInfoS2s');
  const infoTip = byId('startDateTipS2s');
  const saturdayMode = byId<HTMLInputElement>('saturdayModeS2s');
  const makeupMode = byId<HTMLInputElement>('makeupModeS2s');
  const tripsInput = byId<HTMLInputElement>('weekendTripsS2s');
  const tripAdviceEl = byId('tripAdviceS2s');
  const workdayFare = byId<HTMLInputElement>('workdayFareS2s');
  const weekendFare = byId<HTMLInputElement>('weekendFareS2s');
  const refRow = byId('refRowS2s');
  const refText = byId('refTextS2s');
  const band = byId('calBandS2s');
  const daysEl = byId('windowDaysS2s');
  const tripsEl = byId('windowTripsS2s');
  const toast = byId('calToastS2s');
  const buyCard = byId('buyAdviceS2s');
  const costTable = byId('costTableS2s');
  const result = byId('routeResult');

  const state: WindowState = {
    s: DEFAULT_START,
    k: 0,
    pw: DEFAULT_FARE,
    pn: DEFAULT_NONWORKDAY_JIAO / 10,
    mk: false,
    sat: false,
  };
  let lastKm: number | null = null;
  let requestId = 0;

  const picker = createDatePicker(startDateBtn, startDatePop, startDateInput, {
    min: startDateInput.min,
    max: startDateInput.max,
    value: state.s,
    onSelect: iso => applyStart(iso),
    onReject: () => showToast(toast, OUT_OF_RANGE),
  });

  function showInfo(): void {
    infoTip.hidden = false;
    infoBtn.setAttribute('aria-expanded', 'true');
  }
  function hideInfo(): void {
    infoTip.hidden = true;
    infoBtn.setAttribute('aria-expanded', 'false');
  }
  let pointerPress = false;
  let pressedHidden = true;
  infoBtn.addEventListener('pointerdown', () => {
    pointerPress = true;
    pressedHidden = infoTip.hidden;
  });
  infoBtn.addEventListener('pointerenter', event => {
    if (event.pointerType === 'mouse') showInfo();
  });
  infoBtn.addEventListener('pointerleave', event => {
    if (event.pointerType === 'mouse') hideInfo();
  });
  infoBtn.addEventListener('focus', () => { if (!pointerPress) showInfo(); });
  infoBtn.addEventListener('blur', () => { pointerPress = false; hideInfo(); });
  infoBtn.addEventListener('click', () => {
    if (pressedHidden) showInfo(); else hideInfo();
    pointerPress = false;
  });
  infoBtn.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') pressedHidden = false;
    if (event.key === 'Escape') {
      hideInfo();
      infoBtn.blur();
    }
  });
  document.addEventListener('pointerdown', event => {
    const node = event.target as Node;
    if (!infoTip.hidden && !infoBtn.contains(node) && !infoTip.contains(node)) hideInfo();
  }, true);

  function normalizeFare(value: number): number {
    const integer = Math.trunc(value);
    return Number.isFinite(integer) && integer >= FARE_MIN && integer <= FARE_MAX ? integer : DEFAULT_FARE;
  }

  function applyStart(iso: string): void {
    if (!checkWindow(iso)) {
      showToast(toast, OUT_OF_RANGE);
      return;
    }
    state.s = iso;
    clearToast(toast);
    rebuild();
  }

  function renderRefRow(): void {
    if (lastKm === null) {
      refRow.hidden = true;
      return;
    }
    const raw = fareFinal(lastKm);
    refText.textContent = lastKm >= 126
      ? '参考票价按 ¥15 估算（126 公里以上无法用 3–15 元表达）'
      : `按当前乘距估算的单程票价 ¥${raw}`;
    refRow.hidden = false;
  }

  function rebuild(): void {
    const summary = summarizeWindow(buildWindow(state.s), { saturdayWork: state.sat, makeup: state.mk });
    const nonWorkTrips = clampWeekendTrips(state.k, summary);
    state.k = nonWorkTrips;
    const rides = ridesForWindow(summary, nonWorkTrips);
    const workdayJiao = state.pw * 10;
    const nonWorkdayJiao = state.pn * 10;
    const tripOptions = { workdayJiao, nonWorkdayJiao, weekendTrips: nonWorkTrips };
    const comparison = comparePasses(buildTrips(summary, tripOptions), PASSES);
    const advice = advisePurchase(comparison, summary, nonWorkTrips, state.s);
    const input: WindowTableInput = {
      rides,
      workdayJiao,
      nonWorkdayJiao,
      comparison,
      advice,
      expiresOn: advice.expiresOn,
    };

    picker.setValue(state.s);
    saturdayMode.checked = state.sat;
    makeupMode.checked = state.mk;
    tripsInput.max = String(summary.nonWorkDates.length);
    tripsInput.value = String(nonWorkTrips);
    tripAdviceEl.textContent = tripAdvice(summary, tripOptions, PASSES);
    workdayFare.value = String(state.pw);
    weekendFare.value = String(state.pn);

    renderBand(band, summary);
    renderSummary(daysEl, tripsEl, summary, nonWorkTrips, rides);
    renderWindowCostTable(costTable, input);
    renderBuyAdvice(buyCard, input);
    renderRefRow();
  }

  function onTripsInput(): void {
    const raw = tripsInput.value.trim();
    const parsed = /^\d+$/.test(raw) ? Number.parseInt(raw, 10) : Number.NaN;
    const cap = Number.parseInt(tripsInput.max, 10) || 0;
    let next: number;
    if (!Number.isFinite(parsed) || parsed < 0) {
      next = 0;
      showToast(toast, `非工作日出行次数 ${raw || '空'} 非法，已回落 0`);
    } else if (parsed > cap) {
      next = cap;
      showToast(toast, `非工作日出行次数已按窗口上限 ${cap} 收敛`);
    } else {
      next = parsed;
    }
    state.k = next;
    rebuild();
  }
  tripsInput.addEventListener('input', onTripsInput);
  tripsInput.addEventListener('change', onTripsInput);
  saturdayMode.addEventListener('change', () => { state.sat = saturdayMode.checked; rebuild(); });
  makeupMode.addEventListener('change', () => { state.mk = makeupMode.checked; rebuild(); });
  workdayFare.addEventListener('change', () => { state.pw = normalizeFare(Number(workdayFare.value)); rebuild(); });
  weekendFare.addEventListener('change', () => { state.pn = normalizeFare(Number(weekendFare.value)); rebuild(); });

  async function renderRoute() {
    const token = ++requestId;
    const start = from.get(), end = to.get();
    const route = graph[start] && graph[end] && start !== end ? dijkstra(start) : null;
    if (!route || !(end in route.dist)) {
      result.innerHTML = `<div class="no-route">${start === end ? '起点和终点相同。' : '无法计算该站对间的路径。'}</div>`;
      lastKm = null;
      rebuild();
      return;
    }
    const km = route.dist[end] / 1000;
    lastKm = km;
    const [lookup, geometry] = await Promise.all([officialPair(start, end), loadGeometry()]);
    if (token !== requestId) return;

    const pair = lookup.pair;
    const options = pair?.r[0]?.opts.filter(option => option.desc) ?? [];
    if (!pair || options.length === 0) {
      const path: string[] = [];
      for (let stop: string | undefined = end; stop; stop = route.prev[stop]) path.push(stop);
      result.innerHTML = estimateResult(path.reverse(), km);
      wireJourney(result);
      rebuild();
      if (!pair?.r.length) maybeShowS2sModal();
      return;
    }
    const { p: fare, lt: lineType } = pair;
    function paint(index: number) {
      const option = options[index];
      const parsed = parseOfficialPath(option.desc);
      const segments = lookup.reversed ? parsed.reverse().map(segment => ({ line: segment.line, from: segment.to, to: segment.from })) : parsed;
      const plans = options.length < 2 ? '' : '<div class="plan-switch">' + options.map((choice, position) =>
        `<button class="plan-btn${position === index ? ' active' : ''}" data-plan="${position}">${choice.name}${choice.tr ? `（${choice.tr} 次换乘）` : ''}</button>`).join('') + '</div>';
      result.innerHTML = `<div class="fare-head"><div class="fare-big">${Number.isInteger(fare) ? fare : fare.toFixed(2)}<span class="u">元</span></div>`
        + `<div class="fare-meta"><div class="fm-1">官方实测票价${lineType && lineType !== 'URBAN' ? ' · ' + lineType : ''}</div>`
        + `<div class="fm-2">${option.min ? `约 ${option.min} 分钟 · ` : ''}${option.tr ? `换乘 ${option.tr} 次` : '无需换乘'}`
        + ` · 计价里程约 ${km.toFixed(1)} 公里（本页按站间距推算）</div></div></div>`
        + plans + renderJourney(segments) + '<div class="map-row">' + (geometry ? renderMapBox(geometry, segments, start, end) : '')
        + priceCards(km, fare) + '</div><div class="fare-foot"><span>里程按公开站间距推算最短路径 · 老方案（2005 版）票价按旧规则与站间距推算，可能与实际扣费有差异，仅供参考</span></div>';
      fitMapLabels(result);
      wireJourney(result);
      if (geometry) wireMap(result, geometry);
      result.querySelectorAll<HTMLButtonElement>('.plan-btn').forEach(button => {
        button.addEventListener('click', () => paint(Number(button.dataset.plan)));
      });
      rebuild();
    }
    paint(0);
  }

  function set(start: string, end: string): void {
    if (start) from.set(start);
    if (end) to.set(end);
  }
  from.onchange = to.onchange = renderRoute;
  byId('swapBtn').addEventListener('click', () => set(to.get(), from.get()));
  document.querySelectorAll<HTMLButtonElement>('#s2sPresets button').forEach(button => {
    button.addEventListener('click', () => {
      const [start, end] = button.dataset.pair!.split(',');
      set(start, end);
    });
  });
  onHearingChange(renderRoute);
  window.addEventListener('resize', () => fitMapLabels());
  rebuild();
  void renderRoute();

  return {
    get: () => ({ from: from.get(), to: to.get() }),
    set,
    getWindow: () => ({ ...state }),
    applyWindow(patch: Partial<WindowState>) {
      if (patch.s !== undefined && checkWindow(patch.s)) state.s = patch.s;
      if (patch.pw !== undefined) state.pw = normalizeFare(patch.pw);
      if (patch.pn !== undefined) state.pn = normalizeFare(patch.pn);
      if (patch.mk !== undefined) state.mk = Boolean(patch.mk);
      if (patch.sat !== undefined) state.sat = Boolean(patch.sat);
      if (patch.k !== undefined && Number.isFinite(patch.k)) state.k = Math.trunc(patch.k);
      rebuild();
    },
  };
}
