import type { MouseEvent } from 'react';
import { Link, NavLink, Outlet } from 'react-router';
import { useTranslation } from 'react-i18next';
import { HeaderMenu } from './HeaderMenu';

/** Header (wordmark, Home and History tabs, menu) and the main region. */
export function AppShell() {
  const { t } = useTranslation();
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
