import { useTranslation } from 'react-i18next';
import { useSync } from './SyncContext';

/** Shown once per account when sync was turned on by the default. The switch is one tap away. */
export function SyncOnNotice() {
  const { t } = useTranslation();
  const sync = useSync();
  if (!sync.notice) return null;
  return (
    <div className="body narrow">
      <div className="ban info" role="region" aria-label={t('ui.sync.notice.title')}>
        <div className="stack" style={{ gap: 8 }}>
          <p className="h3">{t('ui.sync.notice.title')}</p>
          <p className="small">{t('ui.sync.notice.body')}</p>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-ghost sm" onClick={() => {
                sync.dismissNotice();
              }}>
              {t('ui.sync.notice.ok')}
            </button>
            <button
              type="button"
              className="btn btn-ghost sm"
              onClick={() => {
                sync.setEnabled(false);
              }}
            >
              {t('ui.sync.notice.off')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
