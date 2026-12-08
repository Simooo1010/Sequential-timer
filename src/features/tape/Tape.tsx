import { useTranslation } from 'react-i18next';
import { blockWeight, type TapeBlockData } from './tapeModel';

/** One block of the tape. Work and break differ by word and pattern, never colour alone. */
export function TapeBlock({ block, showName, quiet }: { block: TapeBlockData; showName?: boolean | undefined; quiet?: boolean | undefined }) {
  const { t } = useTranslation();
  const breakWord = t('ui.session.break');
  // The word "Break" marks a break block; it is not repeated when the name already says it.
  const word = block.kind === 'break' && !(showName && block.name.trim().toLowerCase() === breakWord.toLowerCase()) ? breakWord : null;
  const skipped = block.state === 'skipped' ? t('ui.tape.skipped') : null;
  return (
    <li
      className={`tb ${block.kind === 'break' ? 'tb-break' : 'tb-work'} tb-${block.state}`}
      style={{ flex: `${blockWeight(block.seconds)} 1 0` }}
      aria-current={block.state === 'current' ? 'step' : undefined}
    >
      {showName && <span className="tb-name">{block.name}</span>}
      {(word ?? skipped) && <span className="tb-word">{skipped ?? word}</span>}
      {!quiet && (
        <span className="sr-only">
          {block.name}
          {word ? `, ${word}` : ''}
          {skipped ? `, ${skipped}` : ''}
        </span>
      )}
    </li>
  );
}

/**
 * CSS left for the playhead. Block widths share the row width minus the gaps, so
 * the gaps before the current block are added back (--tape-gap is set in CSS).
 */
function playheadLeft(blocks: readonly TapeBlockData[], fraction: number): string {
  const gaps = Math.max(0, blocks.length - 1);
  const index = Math.max(0, blocks.findIndex((b) => b.state === 'current'));
  return `calc((100% - var(--tape-gap) * ${gaps}) * ${fraction.toFixed(5)} + var(--tape-gap) * ${index})`;
}

/** The tape: one block per activity, flex-grow = minutes, with an optional playhead. */
export function Tape({ blocks, size = 'mid', playhead, showNames }: { blocks: readonly TapeBlockData[]; size?: 'thin' | 'mid'; playhead?: number | undefined; showNames?: boolean | undefined }) {
  return (
    // A thin tape is a picture beside text that already names the items: hidden from screen readers.
    <div className={`tape tape-${size}`} aria-hidden={size === 'thin' ? true : undefined}>
      <ol className="tape-row">
        {blocks.map((b) => (
          <TapeBlock key={b.id} block={b} showName={showNames} quiet={size === 'thin'} />
        ))}
      </ol>
      {playhead !== undefined && <span className="playhead" aria-hidden="true" style={{ left: playheadLeft(blocks, playhead) }} />}
    </div>
  );
}

/**
 * Thin tape for lists (design spec B1.2): sessions or sequences drawn to one
 * shared time scale, so their lengths compare by eye. `scaleSeconds` is the
 * longest item in the list.
 */
export function MiniTape({ blocks, scaleSeconds }: { blocks: readonly TapeBlockData[]; scaleSeconds: number }) {
  const total = blocks.reduce((sum, b) => sum + b.seconds, 0);
  const width = scaleSeconds > 0 ? Math.max(8, Math.min(100, (total / scaleSeconds) * 100)) : 100;
  return (
    <div className="mini-tape" style={{ width: `${width.toFixed(2)}%` }}>
      <Tape blocks={blocks} size="thin" />
    </div>
  );
}
