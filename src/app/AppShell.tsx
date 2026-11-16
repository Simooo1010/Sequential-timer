import type { MouseEvent } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { HeaderMenu } from './HeaderMenu';
import { useStorage } from './StorageContext';
import { useShortcuts } from './useShortcuts';

/** Header (wordmark, Home and History tabs, menu) and the main region. */
export function AppShell() {
  const { t } = useTranslation();
  const storage = useStorage();
  const navigate = useNavigate();
  useShortcuts({
    'new-session': () => {
      void navigate('/plan');
    },
  });
  return (
    <div className="app">
      <a className="skip-link" href="#main" onClick={focusMain}>
        {t('ui.skipToContent')}
      </a>
      <header className="ah">
        <Link to="/" className="wm" aria-label={t('ui.nav.brandHome')}>
          {t('ui.brand')}
        </Link>
        <nav className="tabs" aria-label={t('ui.nav.main')}>
          <NavLink to="/" end>
            {t('ui.nav.home')}
          </NavLink>
          <NavLink to="/history">{t('ui.nav.history')}</NavLink>
        </nav>
        <HeaderMenu />
      </header>
      {storage.status === 'closed' && (
        <div className="body narrow">
          <div className="ban warn" role="alert">
            <div className="stack" style={{ gap: 8 }}>
              <p className="h3">{t('ui.storageClosed.title')}</p>
              <p className="small">{t('ui.storageClosed.body')}</p>
              <div>
                <button
                  type="button"
                  className="btn btn-primary sm"
                  onClick={() => {
                    window.location.reload();
                  }}
                >
                  {t('ui.storageClosed.reload')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      <main id="main" tabIndex={-1}>
        <Outlet />
      </main>
    </div>
  );
}

// With a hash router, "#main" would change the route. Move focus instead.
function focusMain(event: MouseEvent<HTMLAnchorElement>) {
  event.preventDefault();
  document.getElementById('main')?.focus();
}
