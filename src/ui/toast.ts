/** 轻量单条 toast：写入 #calToastS2s 这类 role="status" 容器，超时自动隐藏。 */

const timers = new WeakMap<HTMLElement, number>();

export function showToast(target: HTMLElement, message: string, ms = 2600): void {
  const previous = timers.get(target);
  if (previous !== undefined) window.clearTimeout(previous);
  target.textContent = message;
  target.hidden = false;
  timers.set(target, window.setTimeout(() => {
    target.hidden = true;
    target.textContent = '';
    timers.delete(target);
  }, ms));
}

export function clearToast(target: HTMLElement): void {
  const previous = timers.get(target);
  if (previous !== undefined) window.clearTimeout(previous);
  timers.delete(target);
  target.hidden = true;
  target.textContent = '';
}
