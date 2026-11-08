import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useDocumentTitle } from '../app/useDocumentTitle';

/** Temporary screen for routes that later sub-steps of step 3 fill in. */
export function Placeholder({ titleKey }: { titleKey: 'ui.home.title' | 'ui.history.title' }) {
  const { t } = useTranslation();
  const title = t(titleKey);
  useDocumentTitle(title);
  return (
    <div className="body">
      <h1 className="h1">{title}</h1>
      <div className="card stack">
        <p className="h3">{t('ui.placeholder.title')}</p>
        <p className="muted">{t('ui.placeholder.body')}</p>
      </div>
    </div>
  );
}

export function NotFound() {
  const { t } = useTranslation();
  const title = t('ui.notFound.title');
  useDocumentTitle(title);
  return (
    <div className="body">
      <h1 className="h1">{title}</h1>
      <p className="lead">{t('ui.notFound.body')}</p>
      <p>
        <Link to="/">{t('ui.placeholder.back')}</Link>
      </p>
    </div>
  );
}
