import { useState, type MouseEvent } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { HeaderMenu } from './HeaderMenu';
import { useStorage } from './StorageContext';
import { useShortcuts } from './useShortcuts';
import { HeaderSlotContext } from './HeaderSlot';
import { MoveNotice } from './MoveNotice';
import { UpdateNotice } from './UpdateNotice';
import { SyncOnNotice } from '../sync/SyncOnNotice';
import { LiveOffer } from '../sync/live/LiveBanner';
import { MiniSession } from '../features/session/MiniSession';

/** App bar (tape mark, wordmark, Dashboard / Plan / History pills, menu) and the main region. */
export function AppShell() {
  const { t } = useTranslation();
  const storage = useStorage();
  const navigate = useNavigate();
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const onSession = useLocation().pathname === '/session';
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
      <header className={`ah${onSession ? ' ah-session' : ''}`}>
        <Link to="/" className="wm" aria-label={t('ui.nav.brandHome')}>
          <TapeMark />
          <span>{t('ui.brand')}</span>
        </Link>
        <nav className="tabs" aria-label={t('ui.nav.main')}>
          <NavLink to="/" end>
            {t('ui.nav.home')}
          </NavLink>
          <NavLink to="/plan">{t('ui.nav.plan')}</NavLink>
          <NavLink to="/history">{t('ui.nav.history')}</NavLink>
        </nav>
        <div className="ah-slot" ref={setSlot} />
        <HeaderMenu />
      </header>
      {!onSession && <MoveNotice />}
      {!onSession && <UpdateNotice />}
      {!onSession && <SyncOnNotice />}
      {!onSession && <LiveOffer />}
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
        <HeaderSlotContext.Provider value={slot}>
          <Outlet />
        </HeaderSlotContext.Provider>
      </main>
      <MiniSession />
    </div>
  );
}

// With a hash router, "#main" would change the route. Move focus instead.
function focusMain(event: MouseEvent<HTMLAnchorElement>) {
  event.preventDefault();
  document.getElementById('main')?.focus();
}

/** Logo: a tiny tape of three blocks (done, break, now). Decorative: the link has a label. */
function TapeMark() {
  return (
    <svg className="wm-mark" width="28" height="28" viewBox="0 0 28 28" aria-hidden="true" focusable="false">
      <rect x="1" y="9" width="8" height="10" rx="2" fill="var(--ink)" />
      <rect x="11" y="9" width="5" height="10" rx="2" fill="var(--orange-display)" />
      <rect x="18" y="9" width="9" height="10" rx="2" fill="var(--red-display)" />
    </svg>
  );
}
