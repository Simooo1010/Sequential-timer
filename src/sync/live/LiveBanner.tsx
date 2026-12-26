import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Icon } from '../../app/Icon';
import { useLive } from './LiveContext';

/** "Session running on your computer. Continue here." Shown on the app screens when another device runs a session. */
export function LiveOffer() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const live = useLive();
  const [state, setState] = useState<'idle' | 'busy' | 'failed' | 'gone'>('idle');
  const offer = live.view.offer;
  if (!offer) return null;
  const device = t(`ui.live.device.${offer.label}`);
  return (
    <div className="body narrow">
      <div className="ban info" role="region" aria-label={t('ui.live.offer.title', { device })}>
        <Icon name="info" />
        <div className="stack" style={{ gap: 8 }}>
          <p className="h3">{t('ui.live.offer.title', { device })}</p>
          <p className="small">{t('ui.live.offer.body', { title: offer.title || t('ui.session.untitled') })}</p>
          {state === 'failed' && <p className="small" role="alert">{t('ui.live.offer.failed')}</p>}
          {state === 'gone' && <p className="small" role="alert">{t('ui.live.offer.gone')}</p>}
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary sm"
              disabled={state === 'busy'}
              onClick={() => {
                setState('busy');
                void live.claim().then((result) => {
                  if (result === 'ok') {
                    setState('idle');
                    void navigate('/session');
                  } else setState(result);
                });
              }}
            >
              {t('ui.live.offer.continue')}
            </button>
            <button type="button" className="btn btn-plain sm" onClick={() => { live.dismissOffer(); }}>
              {t('ui.live.offer.later')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** What happened when two devices changed the session at the same moment, or when a second session could not be shared. */
export function LiveNotice({ wrap = false }: { wrap?: boolean }) {
  const { t } = useTranslation();
  const live = useLive();
  const notice = live.view.notice;
  if (!notice) return null;
  const content = (
    <div className="ban info" role="status">
      <Icon name="info" />
      <div className="stack" style={{ gap: 8 }}>
        <p>{t(`ui.live.notice.${notice}`)}</p>
        <div>
          <button type="button" className="btn btn-plain sm" onClick={() => { live.dismissNotice(); }}>
            {t('ui.live.notice.ok')}
          </button>
        </div>
      </div>
    </div>
  );
  return wrap ? <div className="body narrow">{content}</div> : content;
}

/** On the session screen: who plays the alerts, and what happens offline. */
export function LiveAlertsLine({ className }: { className: string }) {
  const { t } = useTranslation();
  const { shared, alertsOn, connected } = useLive().view;
  if (!shared) return null;
  return (
    <p className={className} role="status" data-testid="live-note">
      {!connected
        ? t('ui.live.note.offline')
        : alertsOn === 'self'
          ? t('ui.live.note.alertsSelf')
          : t('ui.live.note.alertsOther', { device: t(`ui.live.device.${alertsOn ?? 'computer'}`) })}
    </p>
  );
}
