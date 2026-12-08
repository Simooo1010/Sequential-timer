import { useTranslation } from 'react-i18next';
import { usePreferences } from '../../app/PreferencesContext';
import { formatFocusTotal, formatShortDate, formatWeekday } from '../format';
import { focusMinutes, hourTicks, type ChartBar, type ChartPeriod, type FocusPiece } from './chartModel';

/**
 * "Week as tapes" (design spec B3): one row per day (or week), each row the
 * finished focus visits of that period laid end to end on one shared time
 * scale, with an hour ruler underneath. Breaks are not drawn.
 * - The current day or week is marked with the word "today" / "this week",
 *   never colour alone.
 * - The whole chart is one role="img" with a text summary that lists every
 *   value; the visible labels are hidden from screen readers.
 */
export function FocusChart({ bars, rows, period }: { bars: readonly ChartBar[]; rows: readonly (readonly FocusPiece[])[]; period: ChartPeriod }) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const first = bars[0];
  const last = bars.at(-1);
  const total = bars.reduce((sum, b) => sum + b.focusMs, 0);
  const label = (b: ChartBar) => (period === 'day' ? formatWeekday(b.dateMs, language) : formatShortDate(b.dateMs, language));
  const values = bars
    .map((b) =>
      t('ui.dashboard.chart.barValue', {
        label: b.current
          ? `${label(b)} (${period === 'day' ? t('ui.dashboard.chart.today') : t('ui.dashboard.chart.thisWeek')})`
          : period === 'day'
            ? label(b)
            : formatShortDate(b.dateMs, language),
        minutes: focusMinutes(b.focusMs),
      }),
    )
    .join(', ');
  const summary =
    first && last
      ? `${t(period === 'day' ? 'ui.dashboard.chart.summaryDaily' : 'ui.dashboard.chart.summaryWeekly', {
          from: formatShortDate(first.dateMs, language),
          to: formatShortDate(last.dateMs, language),
          total: formatFocusTotal(total),
        })} ${values}.`
      : '';

  const maxMs = Math.max(0, ...bars.map((b) => b.focusMs));
  const ticks = hourTicks(maxMs);
  const scaleMs = Math.max(1, (ticks.at(-1) ?? 1) * 3_600_000);
  return (
    <div className="wtape" role="img" aria-label={summary}>
      <div className="chart-x" aria-hidden="true">
        {bars.map((b, i) => (
          <div key={b.key} className="wt-row">
            <span className={`wt-label${b.current ? ' current' : ''}`}>
              {label(b)}
              {b.current && <span className="chart-now">{period === 'day' ? t('ui.dashboard.chart.today') : t('ui.dashboard.chart.thisWeek')}</span>}
            </span>
            <span className="wt-track">
              <span className="wt-fill" style={{ width: `${((b.focusMs / scaleMs) * 100).toFixed(3)}%` }}>
                {(rows[i] ?? []).map((p) => (
                  <span key={p.id} className="wt-piece" style={{ flex: `${p.ms} 1 0` }} />
                ))}
              </span>
            </span>
            <span className="wt-val">{focusMinutes(b.focusMs)}</span>
          </div>
        ))}
      </div>
      {ticks.length > 0 && (
        <div className="wt-ruler" aria-hidden="true">
          <span className="wt-ruler-line">
            {ticks.map((h) => (
              <span key={h} className="ruler-tick" style={{ left: `${(((h * 3_600_000) / scaleMs) * 100).toFixed(3)}%` }}>
                {h === 0 ? '0 h' : `${String(h)} h`}
              </span>
            ))}
          </span>
        </div>
      )}
    </div>
  );
}
