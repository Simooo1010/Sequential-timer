import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { useDocumentTitle } from '../app/useDocumentTitle';
import { Icon } from '../app/Icon';

/** Placeholder until accounts arrive (build step 5). Sign in is shown disabled. */
export function AccountScreen() {
  const { t } = useTranslation();
  const title = t('ui.account.title');
  useDocumentTitle(title);
  const hintId = useId();
  return (
    <div className="body narrow">
      <div className="stack">
        <h1 className="h1">{title}</h1>
        <p className="lead">{t('ui.account.lead')}</p>
      </div>
      <div className="ban info" role="note">
        <Icon name="info" />
        <p>{t('ui.account.body')}</p>
      </div>
      <div className="row">
        <button type="button" className="btn btn-ghost" disabled aria-describedby={hintId}>
          <Icon name="lock" />
          {t('ui.account.signIn')}
        </button>
        <span className="small muted" id={hintId}>
          {t('ui.account.unavailable')}
        </span>
      </div>
    </div>
  );
}
