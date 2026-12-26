/**
 * Messages between draft sync and the planning screen (no data about the plan
 * itself travels here, only ids).
 *
 * - `registerDraftBusy`: the planning screen says which draft is being edited right now.
 *   Sync never writes to that draft: a change from another device waits until the
 *   person stops typing, so nothing is replaced and no cursor moves under their hands.
 * - `onDraftsApplied`: sync wrote these drafts from the cloud; the screen may load them again.
 * - `onDraftCopy`: two devices changed the same draft at the same time. The other version was
 *   kept as a copy; the screen offers to open it.
 */
type Busy = (draftId: string) => boolean;
let busy: Busy = () => false;

export function registerDraftBusy(fn: Busy): () => void {
  busy = fn;
  return () => {
    if (busy === fn) busy = () => false;
  };
}
export function isDraftBusy(draftId: string): boolean {
  try {
    return busy(draftId);
  } catch {
    return false;
  }
}

const applied = new Set<(ids: string[]) => void>();
export function onDraftsApplied(fn: (ids: string[]) => void): () => void {
  applied.add(fn);
  return () => {
    applied.delete(fn);
  };
}
export function emitDraftsApplied(ids: string[]): void {
  if (ids.length > 0) for (const fn of applied) fn(ids);
}

export interface DraftCopy {
  copyId: string;
  ofId: string;
}
const copies = new Set<(c: DraftCopy) => void>();
export function onDraftCopy(fn: (c: DraftCopy) => void): () => void {
  copies.add(fn);
  return () => {
    copies.delete(fn);
  };
}
export function emitDraftCopy(c: DraftCopy): void {
  for (const fn of copies) fn(c);
}
