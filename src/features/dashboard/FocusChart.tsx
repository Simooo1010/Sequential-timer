import { useTranslation } from 'react-i18next';
import { usePreferences } from '../../app/PreferencesContext';
import { formatFocusTotal, formatShortDate, formatWeekday } from '../format';
import { barRatios, focusMinutes, type ChartBar, type ChartPeriod } from './chartModel';

/**
 * Hand-built SVG bar chart (owner decision: no chart package).
 * - The value is printed above every bar: past-day bars (token `bar`) are a
 *   weak 1.48:1 data mark, so the number carries the information.
 * - The current day or week uses `red-display` and the word "today" or
 *   "this week", never colour alone.
 * - The SVG has role="img" with a text summary; the visible labels are hidden
 *   from screen readers to avoid reading them twice.
 */
const VIEW_W = 700;
const VIEW_H = 200;
const TOP = 26; // room for value labels
const BOTTOM = 0;

export function FocusChart({ bars, period }: { bars: readonly ChartBar[]; period: ChartPeriod }) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const ratios = barRatios(bars);
  const slot = VIEW_W / bars.length;
  const barW = Math.min(44, slot * 0.55);
  const plotH = VIEW_H - TOP - BOTTOM;
  // A zero value draws no bar; a small value keeps a visible stub.
  const heights = bars.map((b, i) => (b.focusMs === 0 ? 0 : Math.max(2, (ratios[i] ?? 0) * plotH)));
  const first = bars[0];
  const last = bars.at(-1);
  const total = bars.reduce((sum, b) => sum + b.focusMs, 0);
  const label = (b: ChartBar) => (period === 'day' ? formatWeekday(b.dateMs, language) : formatShortDate(b.dateMs, language));
  const summary =
    first && last
      ? t(period === 'day' ? 'ui.dashboard.chart.summaryDaily' : 'ui.dashboard.chart.summaryWeekly', {
          from: formatShortDate(first.dateMs, language),
          to: formatShortDate(last.dateMs, language),
          total: formatFocusTotal(total),
        })
      : '';

  return (
    <div className="chart-wrap">
      <div className="chart-plot">
        <svg className="chart-svg" viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} role="img" aria-label={summary} preserveAspectRatio="none">
          <line className="chart-base" x1="0" x2={VIEW_W} y1={VIEW_H - 0.5} y2={VIEW_H - 0.5} />
          {bars.map((b, i) => {
            const x = i * slot + (slot - barW) / 2;
            const h = heights[i] ?? 0;
            return <rect key={b.key} className={b.current ? 'chart-bar current' : 'chart-bar'} x={x} y={VIEW_H - h} width={barW} height={h} rx="6" />;
          })}
        </svg>
        {/* Value labels are HTML, so the text keeps its size when the SVG scales. */}
        <div className="chart-vals" aria-hidden="true" style={{ gridTemplateColumns: `repeat(${bars.length}, minmax(0, 1fr))` }}>
          {bars.map((b, i) => (
            <span key={b.key}>
              <span style={{ bottom: `${(((heights[i] ?? 0) / VIEW_H) * 100).toFixed(2)}%` }}>{focusMinutes(b.focusMs)}</span>
            </span>
          ))}
        </div>
      </div>
      <div className="chart-x" aria-hidden="true" style={{ gridTemplateColumns: `repeat(${bars.length}, minmax(0, 1fr))` }}>
        {bars.map((b) => (
          <span key={b.key} className={b.current ? 'current' : undefined}>
            {label(b)}
            {b.current && <span className="chart-now">{period === 'day' ? t('ui.dashboard.chart.today') : t('ui.dashboard.chart.thisWeek')}</span>}
          </span>
        ))}
      </div>
    </div>
  );
}
