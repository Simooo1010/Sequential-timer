/** Desktop keyboard shortcuts: pure decision logic (no DOM access), so it can be unit tested. */

export type ShortcutAction = 'toggle-pause' | 'back' | 'skip' | 'complete' | 'new-session' | 'close';

export interface KeyInfo {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  repeat: boolean;
  defaultPrevented: boolean;
  /** Description of the focused element, or null when nothing is focused. */
  target: { tagName: string; isContentEditable: boolean; role: string | null } | null;
  /** True while a modal dialog or an open menu owns the keyboard. */
  overlayOpen: boolean;
}

const TEXT_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);
// Space already activates these, so the shortcut must not also fire.
const ACTIVATABLE_TAGS = new Set(['BUTTON', 'A', 'SUMMARY']);
const ACTIVATABLE_ROLES = new Set(['button', 'link', 'radio', 'checkbox', 'switch', 'tab', 'menuitem', 'option']);

export function isTextTarget(target: KeyInfo['target']): boolean {
  return target !== null && (TEXT_TAGS.has(target.tagName.toUpperCase()) || target.isContentEditable);
}

/** Returns the action for a key press, or null when the key must keep its normal meaning. */
export function shortcutFor(k: KeyInfo): ShortcutAction | null {
  if (k.defaultPrevented || k.overlayOpen) return null;
  if (k.ctrlKey || k.metaKey || k.altKey || k.shiftKey) return null;
  if (isTextTarget(k.target)) return null;
  switch (k.key) {
    case ' ':
    case 'Spacebar': {
      if (k.repeat) return null;
      const t = k.target;
      if (t && (ACTIVATABLE_TAGS.has(t.tagName.toUpperCase()) || (t.role !== null && ACTIVATABLE_ROLES.has(t.role)))) return null;
      return 'toggle-pause';
    }
    case 'Enter': {
      if (k.repeat) return null;
      const t = k.target;
      if (t && (ACTIVATABLE_TAGS.has(t.tagName.toUpperCase()) || (t.role !== null && ACTIVATABLE_ROLES.has(t.role)))) return null;
      return 'complete';
    }
    case 'ArrowLeft':
      return k.repeat ? null : 'back';
    case 'ArrowRight':
      return k.repeat ? null : 'skip';
    case 'n':
    case 'N':
      return k.repeat ? null : 'new-session';
    case 'Escape':
      return 'close';
    default:
      return null;
  }
}

export function keyInfoFromEvent(event: KeyboardEvent): KeyInfo {
  const el = event.target instanceof HTMLElement ? event.target : null;
  return {
    key: event.key,
    ctrlKey: event.ctrlKey,
    metaKey: event.metaKey,
    altKey: event.altKey,
    shiftKey: event.shiftKey,
    repeat: event.repeat,
    defaultPrevented: event.defaultPrevented,
    target: el ? { tagName: el.tagName, isContentEditable: el.isContentEditable, role: el.getAttribute('role') } : null,
    overlayOpen: document.querySelector('dialog[open]') !== null || document.querySelector('.menu:not([hidden])') !== null,
  };
}
