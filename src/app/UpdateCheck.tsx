import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useInstallGuard } from './UpdateNotice';
import { checkForUpdate, installUpdate, useUpdateStatus } from '../platform/updater';

/** Settings, About: check for a new version now, and install it with one click (Windows app). */
export function UpdateCheck() {
  const { t } = useTranslation();
  const status = useUpdateStatus();
  const canInstall = useInstallGuard();
  const [blocked, setBlocked] = useState(false);
  const busy = status.kind === 'checking' || status.kind === 'installing';
  let message = '';
  if (status.kind === 'checking') message = t('ui.update.checking');
  else if (status.kind === 'none') message = t('ui.update.upToDate');
  else if (status.kind === 'error') message = t('ui.update.error');
  else if (status.kind === 'unavailable') message = t('ui.update.unavailable');
  else if (status.kind === 'installing') message = t('ui.update.installing');
  else if (status.kind === 'available') message = blocked ? t('ui.update.sessionActive') : t('ui.update.available', { version: status.version });
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {status.kind === 'available' ? (
          <button
            type="button"
            className="btn btn-primary sm"
            onClick={() => {
              void canInstall().then((ok) => {
                setBlocked(!ok);
                if (ok) void installUpdate();
              });
            }}
          >
            {t('ui.update.install')}
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-ghost sm"
            disabled={busy}
            onClick={() => {
              void checkForUpdate({ manual: true });
            }}
          >
            {t('ui.update.check')}
          </button>
        )}
      </div>
      <p className="small muted" role="status">
        {message}
      </p>
    </div>
  );
}
