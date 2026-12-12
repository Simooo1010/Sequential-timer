import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { DraftActivity } from '../../domain/schema';
import { formatPlanned } from '../format';
import { dropIndex, resizedSeconds, rulerTicks } from './planTapeModel';

/** Phone layout: the tape is vertical and 7 px of height is one minute (base.css). */
const VERTICAL_PX_PER_MINUTE = 7;

interface Drag {
  id: string;
  kind: 'move' | 'resize';
  pointerId: number;
  startX: number;
  startY: number;
  startSeconds: number;
  moved: boolean;
}

/**
 * Plan tape (design spec section 4.3): one block per step, width = duration.
 * Press a block to select it. Drag its body to reorder, drag its end edge to
 * change the time (1 min steps, 5 with Shift), or press the "+" on a seam to
 * insert a step there. Every pointer action has a keyboard path: the edge
 * handle takes the arrow keys, and the list under the tape moves steps.
 */
export function PlanTape({
  activities,
  selectedId,
  onSelect,
  label,
  onResize,
  onMove,
  onInsert,
}: {
  activities: readonly DraftActivity[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  label: (a: DraftActivity) => string;
  onResize: (id: string, seconds: number) => void;
  onMove: (id: string, to: number) => void;
  onInsert: (index: number) => void;
}) {
  const { t } = useTranslation();
  const total = activities.reduce((sum, a) => sum + a.durationSeconds, 0);
  const listRef = useRef<HTMLOListElement>(null);
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const [offset, setOffset] = useState<{ id: string; px: number } | null>(null);
  const [preview, setPreview] = useState<{ id: string; seconds: number } | null>(null);

  const vertical = () => (listRef.current ? getComputedStyle(listRef.current).flexDirection === 'column' : false);
  const pxPerMinute = () => {
    if (vertical()) return VERTICAL_PX_PER_MINUTE;
    const width = listRef.current?.getBoundingClientRect().width ?? 0;
    return total > 0 ? width / (total / 60) : 0;
  };

  const begin = (e: PointerEvent, a: DraftActivity, kind: Drag['kind']) => {
    if (e.button !== 0) return;
    drag.current = { id: a.id, kind, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, startSeconds: a.durationSeconds, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    if (kind === 'resize') e.stopPropagation();
  };

  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const delta = vertical() ? e.clientY - d.startY : e.clientX - d.startX;
    if (!d.moved && Math.abs(delta) < 6) return;
    d.moved = true;
    if (d.kind === 'resize') {
      setPreview({ id: d.id, seconds: resizedSeconds(d.startSeconds, delta, pxPerMinute(), e.shiftKey ? 5 : 1) });
    } else {
      setOffset({ id: d.id, px: delta });
    }
  };

  const end = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    drag.current = null;
    setOffset(null);
    setPreview(null);
    if (!d.moved) return;
    suppressClick.current = true;
    const isVertical = vertical();
    const delta = isVertical ? e.clientY - d.startY : e.clientX - d.startX;
    if (d.kind === 'resize') {
      const seconds = resizedSeconds(d.startSeconds, delta, pxPerMinute(), e.shiftKey ? 5 : 1);
      if (seconds !== d.startSeconds) onResize(d.id, seconds);
      return;
    }
    const items = Array.from(listRef.current?.children ?? []);
    const centres = items.map((el) => {
      const r = el.getBoundingClientRect();
      return isVertical ? r.top + r.height / 2 : r.left + r.width / 2;
    });
    const from = activities.findIndex((a) => a.id === d.id);
    const to = dropIndex(centres, from, isVertical ? e.clientY : e.clientX);
    if (to !== from) onMove(d.id, to);
  };

  const keyResize = (e: KeyboardEvent, a: DraftActivity) => {
    const grow = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (grow === 0) return;
    e.preventDefault();
    const step = e.shiftKey ? 5 : 1;
    onResize(a.id, resizedSeconds(a.durationSeconds, grow * step, 1, step));
  };

  return (
    <div className="ptape-w">
      <ol ref={listRef} className="ptape" aria-label={t('ui.planning.tapeLabel')}>
        {activities.map((a, i) => {
          const seconds = preview?.id === a.id ? preview.seconds : a.durationSeconds;
          const brk = a.kind === 'break';
          const minutes = seconds / 60;
          // Exact, never rounded up: 1 min 30 s shows as 1:30 min.
          const secs = seconds % 60;
          const whole = Math.floor(minutes);
          const big = seconds < 60 ? String(seconds) : secs === 0 ? String(whole) : `${whole}:${String(secs).padStart(2, '0')}`;
          const unit = seconds >= 60 ? 'min' : 's';
          const selected = a.id === selectedId;
          const dragging = offset?.id === a.id;
          const style = {
            flex: `${Math.max(1, minutes)} 1 0`,
            '--min': Math.max(1, minutes),
            ...(dragging ? { '--drag': `${offset.px}px` } : {}),
          } as CSSProperties;
          return (
            <li key={a.id} className={`ptape-li${dragging ? ' is-drag' : ''}${preview?.id === a.id ? ' is-resize' : ''}`} style={style}>
              {i > 0 && (
                <button type="button" className="pseam" aria-label={t('ui.planning.insertAt', { position: i + 1 })} onClick={() => { onInsert(i); }}>
                  +
                </button>
              )}
              <button
                type="button"
                className={`pblock${brk ? ' pblock-break' : ''}${selected ? ' pblock-sel' : ''}`}
                aria-pressed={selected}
                onPointerDown={(e) => { begin(e, a, 'move'); }}
                onPointerMove={move}
                onPointerUp={end}
                onPointerCancel={end}
                onClick={() => {
                  if (suppressClick.current) {
                    suppressClick.current = false;
                    return;
                  }
                  onSelect(a.id);
                }}
              >
                <span className="pb-tag" aria-hidden="true">
                  {brk ? t('ui.planning.editor.break') : String(i + 1).padStart(2, '0')}
                </span>
                <span className="pb-foot" aria-hidden="true">
                  <span className={`pb-min${minutes < 10 ? ' sm' : ''}`}>
                    {big}
                    <span className="pb-unit">{unit}</span>
                  </span>
                  <span className="pb-name">{label(a)}</span>
                </span>
                <span className="sr-only">
                  {t('ui.planning.blockLabel', { position: i + 1, name: label(a), duration: formatPlanned(seconds) })}
                </span>
              </button>
              <span
                className="pgrip"
                role="slider"
                tabIndex={0}
                aria-label={t('ui.planning.resizeLabel', { name: label(a) })}
                aria-valuemin={1}
                aria-valuemax={1440}
                aria-valuenow={Math.round(minutes)}
                aria-valuetext={formatPlanned(seconds)}
                onPointerDown={(e) => { begin(e, a, 'resize'); }}
                onPointerMove={move}
                onPointerUp={end}
                onPointerCancel={end}
                onKeyDown={(e) => { keyResize(e, a); }}
              />
            </li>
          );
        })}
      </ol>
      {total > 0 && (
        <div className="ruler" aria-hidden="true">
          {rulerTicks(total).map((tick) => (
            <span key={tick} className="ruler-tick" style={{ left: `${((tick * 60) / total) * 100}%` }}>
              {tick === 0 ? `0 min` : tick}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
