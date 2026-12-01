import { checkWindow, isIsoDate } from '../core/commute-window.ts';
import { byId } from './dom';
import { currentTab, distanceInput, restoreOnLoad, showTab } from './navigation';
import { createQrDialog } from './share-qr';
import { showToast } from './toast';

interface WindowState {
  s: string;
  k: number;
  pw: number;
  pn: number;
  mk: boolean;
  sat: boolean;
}

interface Stations {
  get(): { from: string; to: string };
  set(from: string, to: string): void;
  getWindow(): WindowState;
  applyWindow(state: Partial<WindowState>): void;
}

async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {}
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  try {
    textarea.select();
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    textarea.remove();
  }
}

export function initShare(stations: Stations): void {
  const button = byId('shareBtn');
  const label = byId('shareBtnText');
  const includeTrip = byId<HTMLInputElement>('shareWithParams');

  function buildUrl(): string {
    const portable = document.querySelector('meta[name="metrochan-offline"]') !== null || !['https:', 'http:'].includes(location.protocol);
    const base = portable
      ? document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href ?? 'https://metrochan.miaotony.xyz/'
      : location.origin + location.pathname;
    const url = new URL(base);
    const tab = currentTab();
    url.search = '';
    url.hash = tab;
    if (tab === 's2s' || tab === 'cost') {
      if (includeTrip.checked) {
        const { from, to } = stations.get();
        if (from) url.searchParams.set('from', from);
        if (to) url.searchParams.set('to', to);
        const win = stations.getWindow();
        url.searchParams.set('s', win.s);
        url.searchParams.set('k', String(win.k));
        url.searchParams.set('pw', String(win.pw));
        url.searchParams.set('pn', String(win.pn));
        url.searchParams.set('mk', win.mk ? '1' : '0');
        url.searchParams.set('sat', win.sat ? '1' : '0');
        url.searchParams.set('v', '2');
      }
    } else {
      const km = distanceInput(tab).value;
      if (km) url.searchParams.set('km', km);
    }
    return url.href;
  }

  async function copyLink(): Promise<boolean> {
    const copied = await copyText(buildUrl());
    label.textContent = copied ? '✅ 已复制链接' : '复制失败，请手动复制';
    button.classList.toggle('done', copied);
    window.setTimeout(() => {
      label.textContent = '🔗 复制当前视图链接';
      button.classList.remove('done');
    }, 2000);
    return copied;
  }
  button.addEventListener('click', copyLink);

  let openQr: (() => void) | undefined;
  function showQr(): void {
    openQr ??= createQrDialog(buildUrl, copyLink, includeTrip);
    openQr();
  }
  byId('qrBtn').addEventListener('click', showQr);
  byId('mQrBtn').addEventListener('click', showQr);

  restoreOnLoad(query => {
    // 默认 URL 没有任何分享参数：不解析、不 rebuild，也不弹「版本不受支持」toast。
    const shareKeys = ['s', 'k', 'pw', 'pn', 'mk', 'sat', 'rides', 'from', 'to', 'v'];
    if (!shareKeys.some(key => query.has(key))) return;

    const messages: string[] = [];
    const version = query.get('v');
    const supported = version === '2';
    // 只有链接确实带了窗口键、且版本不是 v=2 时才算「版本不受支持」；
    // 仅 from/to/rides 的旧链接只提示 rides 弃用，不误报版本问题。
    const windowKeys = ['s', 'k', 'pw', 'pn', 'mk', 'sat'] as const;
    if (!supported && windowKeys.some(key => query.has(key))) messages.push('版本不受支持，已忽略窗口设置');

    const patch: Partial<WindowState> = {};
    if (supported) {
      const start = query.get('s');
      if (start !== null) {
        if (isIsoDate(start) && checkWindow(start)) patch.s = start;
        else messages.push(`起始日 ${start} 非法或越界，已忽略`);
      }
      for (const key of ['pw', 'pn'] as const) {
        const raw = query.get(key);
        if (raw === null) continue;
        const fare = /^-?\d+$/.test(raw) ? Number(raw) : Number.NaN;
        if (Number.isInteger(fare) && fare >= 3 && fare <= 15) patch[key] = fare;
        else messages.push(`${key}=${raw} 超出 3–15，已回落默认 6`);
      }
      for (const key of ['mk', 'sat'] as const) {
        const raw = query.get(key);
        if (raw === null) continue;
        if (raw === '0' || raw === '1') patch[key] = raw === '1';
        else messages.push(`${key}=${raw} 非法，已回落 0`);
      }
    }

    // 先应用起始日/票价/开关，rebuild 后才拿得到正确的 |N| 给次数做 clamp。
    stations.applyWindow(patch);
    if (supported) {
      const raw = query.get('k');
      if (raw !== null) {
        if (!/^\d+$/.test(raw)) messages.push(`非工作日出行次数 ${raw} 非法，已回落 0`);
        else {
          const count = Number.parseInt(raw, 10);
          const cap = Number.parseInt(byId<HTMLInputElement>('weekendTripsS2s').max, 10) || 0;
          if (count > cap) messages.push(`非工作日出行次数已按窗口上限 ${cap} 收敛`);
          stations.applyWindow({ k: count });
        }
      }
    }

    const rides = query.get('rides');
    if (rides !== null) messages.push(`旧参数 rides=${rides} 已不再支持，已忽略`);

    const from = query.get('from');
    const to = query.get('to');
    if (from && to) {
      stations.set(from, to);
      showTab(location.hash.slice(1) === 'cost' ? 'cost' : 's2s');
    }
    if (messages.length > 0) showToast(byId('calToastS2s'), `分享参数：${messages.join('；')}`);
  });
}
