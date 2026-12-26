import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { defaultFocusInfo, defaultPreferences } from '../../src/app/preferences';
import { emptyDraft } from '../../src/domain/validation';
import type { Draft } from '../../src/domain/schema';
import { openStorage, type NamespaceStore, type Storage } from '../../src/storage';
import { decideDraft, hashDraft, runDraftSync } from '../../src/sync/drafts';
import type { RemoteDoc } from '../../src/sync/plan';
import { mergeIntoCloud, mergePrefs, stampChange, type CloudPrefs } from '../../src/sync/prefsMerge';
import { CURSOR_OVERLAP_MS, type RemoteStore } from '../../src/sync/remote';
import { idFactory } from './support/fixtures';

describe('preferences merge', () => {
  const local = (over: Partial<typeof defaultPreferences> = {}) => ({ language: defaultPreferences.language, focusInfo: defaultFocusInfo, ...over });

  it('a device with only defaults never replaces a choice made elsewhere', () => {
    const cloud: CloudPrefs = { language: { v: 'it', at: 50 } };
    const r = mergePrefs(local(), {}, cloud, 100);
    expect(r.apply).toEqual({ language: 'it' });
    expect(r.upload).toBeNull();
  });
  it('defaults are never sent, a first choice made before sync is adopted when the cloud has none', () => {
    expect(mergePrefs(local(), {}, null, 100).upload).toBeNull();
    const r = mergePrefs(local({ language: 'en' }), {}, null, 100);
    expect(r.upload).toEqual({ language: { v: 'en', at: 100 } });
    expect(r.stamps.language).toBe(100);
  });
  it('an old unstamped value on this device loses to the cloud', () => {
    const r = mergePrefs(local({ language: 'en' }), {}, { language: { v: 'it', at: 5 } }, 100);
    expect(r.apply).toEqual({ language: 'it' });
    expect(r.upload).toBeNull();
  });
  it('the newest choice wins per field, and an own newer choice is sent', () => {
    const cloud: CloudPrefs = { language: { v: 'it', at: 10 }, focusInfo: { v: { ...defaultFocusInfo, progress: false }, at: 30 } };
    const r = mergePrefs(local({ language: 'en' }), { language: 20, focusInfo: 5 }, cloud, 100);
    expect(r.upload).toEqual({ language: { v: 'en', at: 20 } });
    expect(r.apply).toEqual({ focusInfo: { ...defaultFocusInfo, progress: false } });
  });
  it('a later choice wins even when the clock is behind', () => {
    const cloud: CloudPrefs = { language: { v: 'it', at: 1_000_000 } };
    const stamps = stampChange({}, ['language'], cloud, 5); // the clock says 5
    expect(stamps.language).toBe(1_000_001);
    const merged = mergeIntoCloud(cloud, { language: { v: 'en', at: stamps.language ?? 0 } });
    expect(merged.language?.v).toBe('en');
  });
  it('merging into the cloud keeps the newer field when two devices send together', () => {
    const merged = mergeIntoCloud({ language: { v: 'it', at: 9 } }, { language: { v: 'en', at: 8 }, focusInfo: { v: defaultFocusInfo, at: 3 } });
    expect(merged.language?.v).toBe('it');
    expect(merged.focusInfo?.at).toBe(3);
  });
});

class FakeRemote implements RemoteStore {
  docs = new Map<string, RemoteDoc>();
  time = 1_000_000;
  list(c: string, since: number | null) {
    return Promise.resolve([...this.docs.entries()].filter(([k, d]) => k.startsWith(`${c}/`) && (since === null || d.updatedAt > since - CURSOR_OVERLAP_MS)).map(([, d]) => ({ ...d })));
  }
  write(c: string, id: string, record: unknown, expectedRev: number): ReturnType<RemoteStore['write']> {
    const key = `${c}/${id}`;
    const current = this.docs.get(key);
    if ((current?.revision ?? 0) !== expectedRev) return Promise.resolve({ ok: false as const, current: current ? { ...current } : null });
    this.time += CURSOR_OVERLAP_MS * 2;
    const revision = expectedRev + 1;
    this.docs.set(key, { id, revision, deleted: record === null, payload: record ? JSON.stringify(record) : '', updatedAt: this.time });
    return Promise.resolve({ ok: true as const, revision });
  }
  watch() {
    return () => undefined;
  }
  deleteAll() {
    return Promise.resolve(0);
  }
}

const opened: Storage[] = [];
let n = 0;
afterEach(() => {
  for (const s of opened.splice(0)) s.close();
});
async function device(): Promise<NamespaceStore> {
  const storage = await openStorage(`draft-db-${String(++n)}`);
  opened.push(storage);
  return storage.namespace('account:user1');
}
const newId = idFactory(9000);
const draft = (title: string, updatedAt = 1_700_000_000_000): Draft => ({ ...emptyDraft('00000000-0000-4000-8000-0000000000d1', updatedAt), title, updatedAt });
const idle = { isBusy: () => false, newId, now: () => 1_700_000_100_000 };

describe('draft sync', () => {
  it('decides like plans, except that a double change is a rebase', () => {
    const d = draft('A');
    const meta = { rev: 1, hash: hashDraft(d), deleted: false };
    const doc = (rev: number, rec: Draft): RemoteDoc => ({ id: rec.id, revision: rev, deleted: false, payload: JSON.stringify(rec), updatedAt: 1 });
    expect(decideDraft(d, meta, undefined)).toBeNull();
    expect(decideDraft({ ...d, title: 'B' }, meta, undefined)).toEqual({ type: 'upload', expectedRev: 1 });
    expect(decideDraft(d, meta, doc(2, { ...d, title: 'C' }))).toMatchObject({ type: 'apply' });
    expect(decideDraft({ ...d, title: 'B' }, meta, doc(2, { ...d, title: 'C' }))).toMatchObject({ type: 'rebase', remoteRevision: 2 });
  });

  it('sends a draft to another device, and an edit travels back', async () => {
    const remote = new FakeRemote();
    const a = await device();
    const b = await device();
    await a.drafts.put(draft('Morning plan'));
    expect(await runDraftSync(a, remote, idle)).toMatchObject({ uploaded: 1 });
    expect(await runDraftSync(b, remote, idle)).toMatchObject({ applied: 1 });
    expect((await b.drafts.get(draft('').id))?.title).toBe('Morning plan');
    await b.drafts.put(draft('Morning plan v2', 1_700_000_001_000));
    await runDraftSync(b, remote, idle);
    await runDraftSync(a, remote, idle);
    expect((await a.drafts.get(draft('').id))?.title).toBe('Morning plan v2');
  });

  it('empty drafts never go to the cloud', async () => {
    const remote = new FakeRemote();
    const a = await device();
    await a.drafts.put(draft(''));
    expect(await runDraftSync(a, remote, idle)).toMatchObject({ uploaded: 0 });
    expect(remote.docs.size).toBe(0);
  });

  it('sends a draft that is being edited, but never writes a cloud change into it until the pause', async () => {
    const remote = new FakeRemote();
    const a = await device();
    const b = await device();
    await a.drafts.put(draft('One'));
    await runDraftSync(a, remote, idle);
    await runDraftSync(b, remote, idle);
    await a.drafts.put(draft('Two', 1_700_000_002_000));
    await runDraftSync(a, remote, idle);
    // b is typing in this draft now
    const s1 = await runDraftSync(b, remote, { ...idle, isBusy: () => true });
    expect(s1).toMatchObject({ applied: 0, deferred: 1 });
    expect((await b.drafts.get(draft('').id))?.title).toBe('One');
    const s2 = await runDraftSync(b, remote, idle); // the deferred cloud change is not lost: the cursor did not pass it
    expect(s2).toMatchObject({ applied: 1 });
    expect((await b.drafts.get(draft('').id))?.title).toBe('Two');
  });

  it('two devices change the same draft: both versions are kept', async () => {
    const remote = new FakeRemote();
    const a = await device();
    const b = await device();
    await a.drafts.put(draft('Base'));
    await runDraftSync(a, remote, idle);
    await runDraftSync(b, remote, idle);
    await a.drafts.put(draft('From A', 1_700_000_005_000));
    await b.drafts.put(draft('From B', 1_700_000_006_000));
    await runDraftSync(a, remote, idle); // A reaches the cloud first
    const sb = await runDraftSync(b, remote, idle); // B finds A's version, keeps its own on the draft
    expect(sb).toMatchObject({ copies: 1 });
    await runDraftSync(b, remote, idle); // B uploads its version over the cloud one
    await runDraftSync(a, remote, idle);
    const titles = async (s: NamespaceStore) => (await s.drafts.list()).items.map((d) => d.title).sort();
    expect(await titles(b)).toEqual(['From A', 'From B']);
    expect(await titles(a)).toEqual(['From A', 'From B']);
    expect((await a.drafts.get(draft('').id))?.title).toBe('From B');
    // the copy sits below the draft in "latest"
    const all = (await b.drafts.list()).items.sort((x, y) => y.updatedAt - x.updatedAt);
    expect(all[0]?.title).toBe('From B');
    // and then nothing keeps moving
    expect(await runDraftSync(a, remote, idle)).toMatchObject({ uploaded: 0, applied: 0, copies: 0 });
    expect(await runDraftSync(b, remote, idle)).toMatchObject({ uploaded: 0, applied: 0, copies: 0 });
  });
});
