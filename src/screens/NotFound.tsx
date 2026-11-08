import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useDocumentTitle } from '../app/useDocumentTitle';

/** Temporary /plan screen until the planning screen (sub-step 3c) is merged. */
export function PlanComingSoon() {
  const { t } = useTranslation();
  const title = t('ui.planSoon.title');
  useDocumentTitle(title);
  return (
    <div className="body narrow">
      <h1 className="h1">{title}</h1>
      <p className="lead">{t('ui.planSoon.body')}</p>
      <p>
        <Link to="/">{t('ui.placeholder.back')}</Link>
      </p>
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
