import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useStorage } from './StorageContext';
import { Icon } from './Icon';
import { checkForUpdate, installUpdate, noticeShown, postponeUpdate, updatesSupported, useUpdateStatus } from '../platform/updater';
import { FIRST_CHECK_DELAY_MS, RECHECK_MS } from '../platform/updateRules';

/** True when a session is running here: installing would close it, so the person finishes it first. */
export function useInstallGuard(): () => Promise<boolean> {
  const storage = useStorage();
  return async () => {
    if (storage.status !== 'ready') return true;
    return (await storage.storage.activeSessionPointer()) === null;
  };
}

/** Checks for updates in the background (Windows app) and shows a small notice that can be postponed. */
export function UpdateNotice() {
  const { t } = useTranslation();
  const status = useUpdateStatus();
  const canInstall = useInstallGuard();
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    if (!updatesSupported()) return;
    const first = window.setTimeout(() => void checkForUpdate(), FIRST_CHECK_DELAY_MS);
    const again = window.setInterval(() => void checkForUpdate(), RECHECK_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(again);
    };
  }, []);

  if (!noticeShown(status) || status.kind !== 'available') return null;
  return (
    <div className="body narrow">
      <div className="ban info" role="region" aria-label={t('ui.update.title')}>
        <Icon name="info" />
        <div className="stack" style={{ gap: 8 }}>
          <p className="h3">{t('ui.update.available', { version: status.version })}</p>
          <p className="small">{blocked ? t('ui.update.sessionActive') : t('ui.update.body')}</p>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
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
            <button type="button" className="btn btn-ghost sm" onClick={postponeUpdate}>
              {t('ui.update.later')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
