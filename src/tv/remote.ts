/**
 * TV remote support (arrows, OK, Back), started only in the TV app. It takes the
 * arrow keys before the app's desktop shortcuts, so they move the focus and never
 * skip a step or change a duration by accident.
 */
import { nextIndex, type Direction } from './geometry';

declare global {
  interface Window {
    /** Called by the TV app on the Back key. True: the page handled it. */
    stepClockTvBack?: () => boolean;
    /** Provided by the TV app. */
    StepClockTv?: { keepScreenOn(on: boolean): void };
  }
}

const ARROWS: Record<string, Direction> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
const FOCUSABLE = 'a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"])';
/** Where the focus goes on a new screen, best first. */
const PRIMARY = ['.btn-main', '.handoff .btn-primary', '.ctl .btn-primary', '.btn-primary', 'a[href], button'];
const TEXT_TYPES = new Set(['', 'text', 'email', 'password', 'search', 'url', 'tel', 'number']);

function openDialog(): HTMLDialogElement | null {
  const all = document.querySelectorAll<HTMLDialogElement>('dialog[open]');
  return all[all.length - 1] ?? null;
}

function openMenu(): HTMLElement | null {
  return document.querySelector<HTMLElement>('.menu:not([hidden])');
}

function usable(el: HTMLElement): boolean {
  if (el.matches(':disabled, .skip-link')) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 1 && rect.height > 1 && getComputedStyle(el).visibility !== 'hidden';
}

function candidates(root: ParentNode): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(usable);
}

function isTextField(el: Element | null): el is HTMLInputElement | HTMLTextAreaElement {
  return el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && TEXT_TYPES.has(el.getAttribute('type') ?? ''));
}

function focus(el: HTMLElement): void {
  // Landing on a text field must not open the on-screen keyboard: OK opens it.
  if (isTextField(el)) el.setAttribute('inputmode', 'none');
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function current(scope: ParentNode): HTMLElement | null {
  const el = document.activeElement;
  return el instanceof HTMLElement && el !== document.body && el.id !== 'main' && scope.contains(el) && usable(el) ? el : null;
}

function focusPrimary(): void {
  const scope = openDialog() ?? openMenu() ?? document.querySelector('main main, #main') ?? document.body;
  if (current(scope)) return;
  for (const selector of PRIMARY) {
    const el = Array.from(scope.querySelectorAll<HTMLElement>(selector)).find(usable);
    if (el) {
      focus(el);
      return;
    }
  }
}

function move(direction: Direction): void {
  const scope = openDialog() ?? openMenu() ?? document;
  const from = current(scope);
  if (!from) {
    focusPrimary();
    return;
  }
  const all = candidates(scope).filter((el) => el !== from);
  const pick = (list: HTMLElement[]) => {
    const i = nextIndex(from.getBoundingClientRect(), list.map((el) => el.getBoundingClientRect()), direction);
    return i === null ? undefined : list[i];
  };
  // The floating mini player is over the page, not in it: only when the page has nothing that way.
  const target = pick(all.filter((el) => !el.closest('.mini'))) ?? pick(all);
  if (target) focus(target);
  // Nothing further that way: scroll, so text past the last control can be read. An open menu
  // stays where it is.
  else if ((direction === 'up' || direction === 'down') && !openMenu()) window.scrollBy({ top: direction === 'down' ? 160 : -160 });
}

/** True when the focused control needs this arrow itself. */
function keepsArrow(el: Element | null, direction: Direction): boolean {
  const horizontal = direction === 'left' || direction === 'right';
  if (el instanceof HTMLInputElement && el.type === 'range') return horizontal;
  if (isTextField(el) && el.getAttribute('inputmode') !== 'none') return horizontal;
  return false;
}

function onKeyDown(event: KeyboardEvent): void {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const el = document.activeElement;
  const direction = ARROWS[event.key];
  if (direction) {
    if (keepsArrow(el, direction)) return;
    event.preventDefault();
    event.stopPropagation();
    move(direction);
    return;
  }
  if (event.key !== 'Enter') return;
  if (isTextField(el) && el.getAttribute('inputmode') === 'none') {
    event.preventDefault();
    event.stopPropagation();
    el.removeAttribute('inputmode');
    el.blur();
    el.focus();
  } else if (!current(document)) {
    // OK with nothing focused would otherwise complete the running step.
    event.preventDefault();
    event.stopPropagation();
    focusPrimary();
  }
}

export function handleBack(): boolean {
  const dialog = openDialog();
  if (dialog) {
    // Same path as Escape: the owner can refuse (for example while it is busy).
    if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
    return true;
  }
  if (openMenu()) {
    const target = document.activeElement ?? document.body;
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    return true;
  }
  // An open panel (step editor, pairing code, ...) marks its own close button.
  const close = Array.from(document.querySelectorAll<HTMLElement>('[data-tv-back]')).find(usable);
  if (close) {
    close.click();
    return true;
  }
  // Every screen but the dashboard goes back to the dashboard; a running session keeps running.
  if (window.location.hash !== '' && window.location.hash !== '#/') {
    window.location.hash = '#/';
    return true;
  }
  return false;
}

export function startTvRemote(): () => void {
  let timer: number | undefined;
  const settle = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(focusPrimary, 60);
  };
  const observer = new MutationObserver(settle);
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['open', 'hidden', 'disabled'] });
  window.addEventListener('keydown', onKeyDown, true);
  window.stepClockTvBack = handleBack;
  settle();
  return () => {
    observer.disconnect();
    window.clearTimeout(timer);
    window.removeEventListener('keydown', onKeyDown, true);
    delete window.stepClockTvBack;
  };
}
