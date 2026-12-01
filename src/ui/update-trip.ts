import type { WindowState } from '../panels/s2s/index.ts';
import { byId } from './dom';
import { currentTab, restoreOnLoad, showTab } from './navigation';

interface Stations {
  get(): { from: string; to: string };
  set(from: string, to: string): void;
  getWindow(): WindowState;
  applyWindow(patch: Partial<WindowState>): void;
}

const fields = ['kmNum', 'cityKmNum', 'rides', 'discount', 'showHearing', 'shareWithParams'] as const;
const input = (id: string) => byId<HTMLInputElement>(id);

export function updateTrip(stations: Stations) {
  function snapshot() {
    return {
      ...stations.get(), tab: currentTab(),
      window: stations.getWindow(),
      values: Object.fromEntries(fields.map(id => [id, input(id).type === 'checkbox' ? input(id).checked : input(id).value])),
    };
  }

  const saved: ReturnType<typeof snapshot> | undefined = history.state?.metrochanResume;
  if (saved) {
    const { metrochanResume, ...rest } = history.state;
    history.replaceState(rest, '');
    restoreOnLoad(() => {
      stations.set(saved.from, saved.to);
      // 旧存档没有 window 字段：保持面板默认窗口即可
      if (saved.window) stations.applyWindow(saved.window);
      for (const id of fields) {
        const field = input(id), value = saved.values[id];
        if (typeof value === 'boolean') {
          field.checked = value;
          field.dispatchEvent(new Event('change'));
        } else if (typeof value === 'string') {
          field.value = value;
          field.dispatchEvent(new Event('input'));
        }
      }
      showTab(saved.tab);
    });
  }
  return {
    resume() {
      history.replaceState({ ...history.state, metrochanResume: snapshot() }, '');
      location.reload();
    },
    summary() {
      const { from, to } = stations.get();
      switch (currentTab()) {
        case 's2s':
        case 'cost': {
          const window = stations.getWindow();
          return [from + ' → ' + to, `${window.s} 起 · 非工作日 ${window.k} 次`];
        }
        case 'dist': return ['按乘距 · ' + input('kmNum').value + ' 公里', `${input('rides').value} 次/月`];
        case 'cities': return ['城市对比', `${input('cityKmNum').value} 公里`];
        case 'change': return ['改版详情', ''];
      }
    },
  };
}

export type UpdateTrip = ReturnType<typeof updateTrip>;
