import { useTranslation } from 'react-i18next';
import { blockWeight, type TapeBlockData } from './tapeModel';

/** One block of the tape. Work and break differ by word and pattern, never colour alone. */
export function TapeBlock({ block, showName, quiet, playhead, detail }: { block: TapeBlockData; showName?: boolean | undefined; quiet?: boolean | undefined; playhead?: number | undefined; detail?: string | undefined }) {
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
      {detail && <span className="tb-dur" aria-hidden="true">{detail}</span>}
      {(word ?? skipped) && <span className="tb-word">{skipped ?? word}</span>}
      {!quiet && (
        <span className="sr-only">
          {block.name}
          {word ? `, ${word}` : ''}
          {skipped ? `, ${skipped}` : ''}
        </span>
      )}
      {playhead !== undefined && <span className="playhead" aria-hidden="true" style={{ left: `${(Math.min(1, Math.max(0, playhead)) * 100).toFixed(3)}%` }} />}
    </li>
  );
}

/**
 * The tape: one block per activity, flex-grow = minutes. `playhead` is the
 * progress (0 to 1) of the current block; the playhead is drawn inside that
 * block, so it always matches the block's real position and width.
 */
export function Tape({ blocks, size = 'mid', playhead, showNames, detail }: { blocks: readonly TapeBlockData[]; size?: 'thin' | 'mid'; playhead?: number | undefined; showNames?: boolean | undefined; detail?: ((b: TapeBlockData) => string) | undefined }) {
  return (
    // A thin tape is a picture beside text that already names the items: hidden from screen readers.
    <div className={`tape tape-${size}`} aria-hidden={size === 'thin' ? true : undefined}>
      <ol className="tape-row">
        {blocks.map((b) => (
          <TapeBlock key={b.id} block={b} showName={showNames} quiet={size === 'thin'} playhead={b.state === 'current' ? playhead : undefined} detail={detail?.(b)} />
        ))}
      </ol>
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
