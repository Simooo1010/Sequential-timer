import { describe, expect, it } from 'vitest';
import { LIMITS, draftSchema } from '../../src/domain/schema';
import { planFromDraft } from '../../src/domain/validation';
import { STARTER_TEMPLATES, draftFromTemplate } from '../../src/features/starter/templates';
import { MAX_SHARE_CHARS, decodeShare, draftFromShared, encodeShare, shareUrl } from '../../src/features/starter/shareLink';

let n = 0;
const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

describe('starter templates', () => {
  it.each(STARTER_TEMPLATES.flatMap((t) => (['en', 'it'] as const).map((l) => [t.id, l] as const)))('%s (%s) is a startable plan', (id, lang) => {
    const template = STARTER_TEMPLATES.find((t) => t.id === id) as (typeof STARTER_TEMPLATES)[number];
    const draft = draftFromTemplate(template, lang, 1000, newId);
    expect(draftSchema.safeParse(draft).success).toBe(true);
    expect(planFromDraft(draft).ok).toBe(true);
    expect(draft.sequenceId).toBeNull();
  });
  it('covers five uses', () => {
    expect(STARTER_TEMPLATES.map((t) => t.id)).toEqual(['deep-work', 'workshop', 'workout', 'morning', 'cooking']);
  });
});

describe('share link', () => {
  const draft = draftFromTemplate(STARTER_TEMPLATES[1] as (typeof STARTER_TEMPLATES)[number], 'it', 5, newId);
  it('round-trips a plan, including accents and emoji', () => {
    const d = { ...draft, title: 'Città ☕ 日本', activities: draft.activities.map((a, i) => (i === 0 ? { ...a, name: 'Più 🚀' } : a)) };
    const result = decodeShare(encodeShare(d), newId);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.title).toBe('Città ☕ 日本');
    expect(result.plan.activities.map((a) => [a.name, a.kind, a.durationSeconds])).toEqual(d.activities.map((a) => [a.name.trim(), a.kind, a.durationSeconds]));
    expect(result.plan.transitionMode).toBe(d.transitionMode);
  });
  it('builds an import link that drops any old fragment', () => {
    const url = shareUrl('https://x.test/app/?a=1#/plan', draft);
    expect(url.startsWith('https://x.test/app/?a=1#/import?d=')).toBe(true);
  });
  it('rejects empty, oversized and non-base64 input', () => {
    expect(decodeShare(null)).toEqual({ ok: false, reason: 'empty' });
    expect(decodeShare('A'.repeat(MAX_SHARE_CHARS + 1))).toEqual({ ok: false, reason: 'tooLong' });
    expect(decodeShare('<script>alert(1)</script>')).toEqual({ ok: false, reason: 'invalid' });
    expect(decodeShare('%%%')).toEqual({ ok: false, reason: 'invalid' });
  });
  it('rejects wrong shape, version, kinds, durations and counts', () => {
    const ok = { v: 1, t: 'x', m: 'm', s: [['a', 'w', 60]] };
    expect(decodeShare(b64(ok), newId).ok).toBe(true);
    for (const bad of [
      { ...ok, v: 2 },
      { ...ok, m: 'z' },
      { ...ok, t: 5 },
      { ...ok, s: [] },
      { ...ok, s: [['a', 'x', 60]] },
      { ...ok, s: [['a', 'w', 0]] },
      { ...ok, s: [['a', 'w', LIMITS.maxDurationSeconds + 1]] },
      { ...ok, s: [['a', 'w', 1.5]] },
      { ...ok, s: [['', 'w', 60]] },
      { ...ok, s: [['a\u0000b', 'w', 60]] },
      { ...ok, s: [['a', 'w']] },
      { ...ok, s: Array.from({ length: LIMITS.maxActivities + 1 }, () => ['a', 'w', 60]) },
      { ...ok, s: [['n'.repeat(LIMITS.maxNameLength + 1), 'w', 60]] },
      [1, 2],
      null,
    ]) {
      expect(decodeShare(b64(bad), newId).ok).toBe(false);
    }
    expect(decodeShare(Buffer.from('not json').toString('base64url')).ok).toBe(false);
    expect(decodeShare(Buffer.from([0xff, 0xfe, 0xfd]).toString('base64url')).ok).toBe(false);
  });
  it('imports as a new draft with fresh ids and no link to a saved sequence', () => {
    const result = decodeShare(encodeShare(draft), newId);
    if (!result.ok) throw new Error('decode failed');
    const imported = draftFromShared(result.plan, 99, newId);
    expect(draftSchema.safeParse(imported).success).toBe(true);
    expect(imported.id).not.toBe(draft.id);
    expect(imported.sequenceId).toBeNull();
    expect(imported.updatedAt).toBe(99);
  });
});

describe('PWA manifest', () => {
  it('is installable and needs no service worker', async () => {
    const { readFileSync, existsSync } = await import('node:fs');
    const manifest = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8')) as { display: string; start_url: string; icons: { src: string; sizes: string }[] };
    expect(manifest.display).toBe('standalone');
    expect(manifest.icons.some((i) => i.sizes === '192x192')).toBe(true);
    expect(manifest.icons.some((i) => i.sizes === '512x512')).toBe(true);
    for (const icon of manifest.icons) expect(existsSync(`public${icon.src}`)).toBe(true);
    expect(readFileSync('index.html', 'utf8')).toContain('rel="manifest"');
  });
});
