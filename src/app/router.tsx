import { createHashRouter } from 'react-router';
import { AppShell } from './AppShell';
import { NotFound } from '../screens/NotFound';
import { SettingsScreen } from '../screens/SettingsScreen';
import { AccountScreen } from '../screens/AccountScreen';
import { DashboardScreen } from '../features/dashboard/DashboardScreen';
import { HistoryScreen } from '../features/history/HistoryScreen';
import { PlanningScreen } from '../features/planning/PlanningScreen';
import { SessionScreen } from '../features/session/SessionScreen';
import { ImportScreen } from '../features/starter/ImportScreen';
import { DesktopSignIn } from '../screens/DesktopSignIn';
import { TvLinkScreen } from '../screens/TvLinkScreen';
import { CompactScreen } from '../features/session/CompactScreen';

/**
 * Hash routes: they need no server rewrite (vercel.json stays unchanged) and
 * work from local files in the later Windows (Tauri) build.
 */
export function createAppRouter() {
  return createHashRouter([
    // Compact view (step 4b): no header or navigation, for the small always-on-top window.
    { path: 'compact', element: <CompactScreen /> },
    // Opened in the system browser by the Windows app to sign in with Google (no header or navigation).
    { path: 'desktop-signin', element: <DesktopSignIn /> },
    // Opened on the phone to sign in the TV app (no header or navigation).
    { path: 'tv/:code?', element: <TvLinkScreen /> },
    {
      element: <AppShell />,
      children: [
        { index: true, element: <DashboardScreen /> },
        { path: 'history', element: <HistoryScreen /> },
        { path: 'history/:sessionId', element: <HistoryScreen /> },
        { path: 'plan', element: <PlanningScreen /> },
        { path: 'session', element: <SessionScreen /> },
        { path: 'import', element: <ImportScreen /> },
        { path: 'settings', element: <SettingsScreen /> },
        { path: 'account', element: <AccountScreen /> },
        { path: '*', element: <NotFound /> },
      ],
    },
  ]);
}
