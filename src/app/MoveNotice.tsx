import { useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';

/** The first address of the app. Browser data belongs to the address, so people there are guided to move by hand. */
export const OLD_HOST = 'sequential-timer-simone-dr-s-projects.vercel.app';
export const NEW_ORIGIN = 'https://stepclock.vercel.app/';
export const MOVE_NOTICE_DISMISSED_KEY = 'step-clock.moveNotice.dismissed.v1';

function wasDismissed(): boolean {
  try {
    return localStorage.getItem(MOVE_NOTICE_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

/** Small dismissible notice, shown only on the old address. No redirect: it would hide local data. */
export function MoveNotice() {
  const { t } = useTranslation();
  const [hidden, setHidden] = useState(wasDismissed);
  if (window.location.hostname !== OLD_HOST || hidden) return null;
  return (
    <div className="body narrow">
      <div className="ban info" role="region" aria-label={t('ui.moveNotice.title')}>
        <div className="stack" style={{ gap: 8 }}>
          <p className="h3">{t('ui.moveNotice.title')}</p>
          <p className="small">{t('ui.moveNotice.body')}</p>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <Link to="/settings" className="btn btn-primary sm">
              {t('ui.moveNotice.export')}
            </Link>
            <a href={NEW_ORIGIN} className="btn btn-ghost sm">
              {t('ui.moveNotice.open')}
            </a>
            <button
              type="button"
              className="btn btn-ghost sm"
              onClick={() => {
                try {
                  localStorage.setItem(MOVE_NOTICE_DISMISSED_KEY, '1');
                } catch {
                  // Storage blocked: the notice only hides for this visit.
                }
                setHidden(true);
              }}
            >
              {t('ui.moveNotice.dismiss')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
