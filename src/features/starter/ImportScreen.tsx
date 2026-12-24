import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useStorage } from '../../app/StorageContext';
import { useDocumentTitle } from '../../app/useDocumentTitle';
import { formatPlanned } from '../format';
import { decodeShare, draftFromShared } from './shareLink';

/** Opens a shared link: shows what it contains and imports it only when the person agrees. */
export function ImportScreen() {
  const { t } = useTranslation();
  const storage = useStorage();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [failed, setFailed] = useState(false);
  useDocumentTitle(t('ui.share.title'));
  const packed = params.get('d');
  const result = useMemo(() => decodeShare(packed), [packed]);

  const accept = () => {
    if (!result.ok || storage.status !== 'ready') return;
    // Always a NEW draft; nothing the person has is overwritten.
    const draft = draftFromShared(result.plan, Date.now(), () => crypto.randomUUID());
    storage.store.drafts.put(draft).then(
      () => {
        void navigate('/plan', { replace: true });
      },
      () => {
        setFailed(true);
      },
    );
  };

  if (!result.ok) {
    return (
      <div className="body stack">
        <h1 className="h1">{t('ui.share.badTitle')}</h1>
        <div className="ban warn" role="alert">
          <p>{t(result.reason === 'tooLong' ? 'ui.share.tooLong' : 'ui.share.invalid')}</p>
        </div>
        <div>
          <Link className="btn btn-primary" to="/">
            {t('ui.share.home')}
          </Link>
        </div>
      </div>
    );
  }

  const total = result.plan.activities.reduce((sum, a) => sum + a.durationSeconds, 0);
  return (
    <div className="body stack">
      <p className="lab">{t('ui.share.eyebrow')}</p>
      <h1 className="h1">{result.plan.title || t('ui.session.untitled')}</h1>
      <section className="card lg stack">
        <p className="small muted">{t('ui.share.preview', { count: result.plan.activities.length, duration: formatPlanned(total) })}</p>
        <ol className="list-plain">
          {result.plan.activities.map((a) => (
            <li key={a.id}>
              <div className="li-main">
                <div className="h3">{a.name}</div>
                <div className="small muted">
                  {formatPlanned(a.durationSeconds)} · {t(a.kind === 'break' ? 'ui.share.kindBreak' : 'ui.share.kindWork')}
                </div>
              </div>
            </li>
          ))}
        </ol>
        <p className="small muted">{t('ui.share.safe')}</p>
        <div className="row mstack">
          <button type="button" className="btn btn-primary" disabled={storage.status !== 'ready'} onClick={accept}>
            {t('ui.share.accept')}
          </button>
          <Link className="btn btn-ghost" to="/">
            {t('ui.share.cancel')}
          </Link>
        </div>
        {failed && (
          <p className="small" role="alert">
            {t('ui.starter.failed')}
          </p>
        )}
      </section>
    </div>
  );
}
