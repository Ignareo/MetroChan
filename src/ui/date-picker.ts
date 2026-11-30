/**
 * 起始日月历弹层：键盘可达、越界禁用、原生 date 降级。
 * 只负责 #startDateBtnS2s / #startDatePopS2s / #startDateS2s 与弹层内部的
 * #startDateMonthS2s / #startDateGridS2s，其余状态由面板接线层负责。
 */
import { addDays, isIsoDate, localDateToYmd, ymdToLocalDate } from '../core/commute-window.ts';

export interface DatePickerOptions {
  readonly min: string;
  readonly max: string;
  readonly value: string;
  readonly today?: string;
  readonly label?: string;
  readonly onSelect: (iso: string) => void;
  readonly onReject: (iso: string) => void;
}

export interface DatePickerHandle {
  open(): void;
  close(): void;
  isOpen(): boolean;
  setValue(iso: string): void;
  getValue(): string;
  destroy(): void;
}

function shiftMonth(iso: string, delta: number): string {
  const date = ymdToLocalDate(iso);
  const year = date.getFullYear();
  const month = date.getMonth() + delta;
  const days = new Date(year, month + 1, 0).getDate();
  return localDateToYmd(new Date(year, month, Math.min(date.getDate(), days)));
}

export function createDatePicker(
  trigger: HTMLElement,
  popover: HTMLElement,
  input: HTMLInputElement,
  options: DatePickerOptions,
): DatePickerHandle {
  const grid = popover.querySelector<HTMLElement>('#startDateGridS2s, .win-grid');
  const monthEl = popover.querySelector<HTMLElement>('#startDateMonthS2s, .win-month');
  const labelEl = trigger.querySelector<HTMLElement>('#startDateLabelS2s, span');
  if (!grid || !monthEl) throw new Error('Missing date picker grid or month label');

  const labelText = options.label ?? '选择激活起始日';
  let value = options.value;
  let focusIso = value;
  let viewDate = ymdToLocalDate(value);

  function inRange(iso: string): boolean {
    return isIsoDate(iso) && iso >= options.min && iso <= options.max;
  }

  function focusCell(iso: string): void {
    grid!.querySelector<HTMLButtonElement>(`button[data-date="${iso}"]`)?.focus();
  }

  function paint(): void {
    const year = viewDate.getFullYear();
    const month = viewDate.getMonth();
    const lead = (new Date(year, month, 1).getDay() + 6) % 7;
    const days = new Date(year, month + 1, 0).getDate();
    const parts: string[] = [];
    for (let i = 0; i < lead; i++) parts.push('<span class="win-blank" aria-hidden="true"></span>');
    for (let day = 1; day <= days; day++) {
      const iso = localDateToYmd(new Date(year, month, day));
      const enabled = inRange(iso);
      const classes = [iso === value ? 'sel' : '', options.today === iso ? 'today' : '', enabled ? '' : 'off']
        .filter(Boolean).join(' ');
      parts.push(`<button type="button" role="gridcell" data-date="${iso}"`
        + ` class="${classes}"${enabled ? '' : ' disabled aria-disabled="true"'}`
        + ` aria-label="${iso}，${enabled ? '可选' : '不可选'}">${day}</button>`);
    }
    grid!.innerHTML = parts.join('');
    monthEl!.textContent = `${year} 年 ${month + 1} 月`;
  }

  function syncView(iso: string): void {
    const date = ymdToLocalDate(iso);
    viewDate = new Date(date.getFullYear(), date.getMonth(), 1);
  }

  function moveFocus(iso: string): void {
    if (!inRange(iso)) return;
    focusIso = iso;
    const date = ymdToLocalDate(iso);
    if (date.getFullYear() !== viewDate.getFullYear() || date.getMonth() !== viewDate.getMonth()) {
      syncView(iso);
      paint();
    }
    focusCell(iso);
  }

  function close(): void {
    popover.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
  }

  function onTriggerClick(): void {
    if (popover.hidden) handle.open();
    else close();
  }

  function onGridClick(event: MouseEvent): void {
    const cell = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-date]');
    if (!cell) return;
    const iso = cell.dataset.date ?? '';
    if (inRange(iso)) options.onSelect(iso);
    else options.onReject(iso);
    close();
    trigger.focus();
  }

  function onGridKeydown(event: KeyboardEvent): void {
    const cell = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-date]');
    if (!cell) return;
    const iso = cell.dataset.date ?? '';
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      trigger.focus();
      return;
    }
    let target: string | null = null;
    switch (event.key) {
      case 'ArrowLeft': target = addDays(iso, -1); break;
      case 'ArrowRight': target = addDays(iso, 1); break;
      case 'ArrowUp': target = addDays(iso, -7); break;
      case 'ArrowDown': target = addDays(iso, 7); break;
      case 'PageUp': target = shiftMonth(iso, -1); break;
      case 'PageDown': target = shiftMonth(iso, 1); break;
      default: return;
    }
    event.preventDefault();
    moveFocus(target);
  }

  function onNavClick(event: MouseEvent): void {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('.win-nav');
    if (!button) return;
    const delta = Number(button.dataset.nav);
    const desired = shiftMonth(inRange(focusIso) ? focusIso : value, delta);
    if (!inRange(desired)) return;
    focusIso = desired;
    syncView(desired);
    paint();
    focusCell(desired);
  }

  function onInputChange(): void {
    const iso = input.value;
    if (inRange(iso)) options.onSelect(iso);
    else options.onReject(iso);
  }

  function onDocumentPointerDown(event: PointerEvent): void {
    if (popover.hidden) return;
    const node = event.target as Node;
    if (!popover.contains(node) && !trigger.contains(node)) close();
  }

  trigger.addEventListener('click', onTriggerClick);
  grid.addEventListener('click', onGridClick);
  grid.addEventListener('keydown', onGridKeydown);
  popover.querySelectorAll<HTMLButtonElement>('.win-nav').forEach(button => {
    button.addEventListener('click', onNavClick);
  });
  input.addEventListener('change', onInputChange);
  document.addEventListener('pointerdown', onDocumentPointerDown, true);

  const handle: DatePickerHandle = {
    open() {
      popover.hidden = false;
      trigger.setAttribute('aria-expanded', 'true');
      syncView(value);
      focusIso = value;
      paint();
      if (inRange(value)) focusCell(value);
    },
    close,
    isOpen: () => !popover.hidden,
    setValue(iso: string) {
      value = iso;
      input.value = iso;
      if (labelEl) labelEl.textContent = iso;
      trigger.setAttribute('aria-label', `${labelText}，当前 ${iso}`);
      if (!popover.hidden) {
        syncView(iso);
        paint();
      }
    },
    getValue: () => value,
    destroy() {
      trigger.removeEventListener('click', onTriggerClick);
      grid.removeEventListener('click', onGridClick);
      grid.removeEventListener('keydown', onGridKeydown);
      input.removeEventListener('change', onInputChange);
      document.removeEventListener('pointerdown', onDocumentPointerDown, true);
    },
  };

  handle.setValue(value);
  return handle;
}
