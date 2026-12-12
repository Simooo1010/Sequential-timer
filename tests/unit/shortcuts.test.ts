import { describe, expect, it } from 'vitest';
import { shortcutFor, type KeyInfo } from '../../src/app/shortcuts';

const base: KeyInfo = {
  key: 'a',
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  repeat: false,
  defaultPrevented: false,
  target: { tagName: 'BODY', isContentEditable: false, role: null },
  overlayOpen: false,
};
const press = (over: Partial<KeyInfo>) => shortcutFor({ ...base, ...over });

describe('shortcutFor', () => {
  it('maps the required keys', () => {
    expect(press({ key: ' ' })).toBe('toggle-pause');
    expect(press({ key: 'ArrowLeft' })).toBe('back');
    expect(press({ key: 'ArrowRight' })).toBe('skip');
    expect(press({ key: 'n' })).toBe('new-session');
    expect(press({ key: 'N' })).toBe('new-session');
    expect(press({ key: 'Escape' })).toBe('close');
    expect(press({ key: 'Enter' })).toBe('complete');
    expect(press({ key: 'Enter', target: { tagName: 'BUTTON', isContentEditable: false, role: null } })).toBeNull();
  });
  it('ignores other keys', () => {
    expect(press({ key: 'x' })).toBeNull();
  });
  it('leaves text fields alone', () => {
    for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT']) {
      for (const key of [' ', 'ArrowLeft', 'ArrowRight', 'n', 'Escape']) {
        expect(press({ key, target: { tagName, isContentEditable: false, role: null } })).toBeNull();
      }
    }
    expect(press({ key: 'n', target: { tagName: 'DIV', isContentEditable: true, role: null } })).toBeNull();
  });
  it('does not steal Space from a focused button or link', () => {
    expect(press({ key: ' ', target: { tagName: 'BUTTON', isContentEditable: false, role: null } })).toBeNull();
    expect(press({ key: ' ', target: { tagName: 'A', isContentEditable: false, role: null } })).toBeNull();
    expect(press({ key: ' ', target: { tagName: 'SPAN', isContentEditable: false, role: 'radio' } })).toBeNull();
    expect(press({ key: 'ArrowLeft', target: { tagName: 'BUTTON', isContentEditable: false, role: null } })).toBe('back');
  });
  it('ignores modifier combinations, repeats, handled events and open overlays', () => {
    expect(press({ key: 'n', ctrlKey: true })).toBeNull();
    expect(press({ key: 'ArrowLeft', altKey: true })).toBeNull();
    expect(press({ key: 'n', metaKey: true })).toBeNull();
    expect(press({ key: ' ', repeat: true })).toBeNull();
    expect(press({ key: 'ArrowRight', repeat: true })).toBeNull();
    expect(press({ key: ' ', defaultPrevented: true })).toBeNull();
    expect(press({ key: ' ', overlayOpen: true })).toBeNull();
    expect(press({ key: 'Escape', overlayOpen: true })).toBeNull();
  });
});
