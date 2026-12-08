import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import type { DraftActivity } from '../../domain/schema';
import { formatPlanned } from '../format';
import { rulerTicks } from './planTapeModel';

/**
 * Plan tape (design spec section 4.3): one block per step, width = duration.
 * A block is a button: pressing it selects the step and opens its editor.
 */
export function PlanTape({ activities, selectedId, onSelect, label }: { activities: readonly DraftActivity[]; selectedId: string | null; onSelect: (id: string) => void; label: (a: DraftActivity) => string }) {
  const { t } = useTranslation();
  const total = activities.reduce((sum, a) => sum + a.durationSeconds, 0);
  return (
    <div className="ptape-w">
      <ol className="ptape" aria-label={t('ui.planning.tapeLabel')}>
        {activities.map((a, i) => {
          const brk = a.kind === 'break';
          const minutes = a.durationSeconds / 60;
          // Exact, never rounded up: 1 min 30 s shows as 1:30 min.
          const secs = a.durationSeconds % 60;
          const whole = Math.floor(minutes);
          const big = a.durationSeconds < 60 ? String(a.durationSeconds) : secs === 0 ? String(whole) : `${whole}:${String(secs).padStart(2, '0')}`;
          const unit = a.durationSeconds >= 60 ? 'min' : 's';
          const selected = a.id === selectedId;
          return (
            <li key={a.id} className="ptape-li" style={{ flex: `${Math.max(1, minutes)} 1 0`, '--min': Math.max(1, minutes) } as CSSProperties}>
              <button
                type="button"
                className={`pblock${brk ? ' pblock-break' : ''}${selected ? ' pblock-sel' : ''}`}
                aria-pressed={selected}
                aria-label={t('ui.planning.blockLabel', { position: i + 1, name: label(a), duration: formatPlanned(a.durationSeconds) })}
                onClick={() => {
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
              </button>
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
