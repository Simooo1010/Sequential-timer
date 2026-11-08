import { createHashRouter } from 'react-router';
import { AppShell } from './AppShell';
import { NotFound, Placeholder } from '../screens/Placeholder';
import { SettingsScreen } from '../screens/SettingsScreen';
import { AccountScreen } from '../screens/AccountScreen';
import { DashboardScreen } from '../features/dashboard/DashboardScreen';

/**
 * Hash routes: they need no server rewrite (vercel.json stays unchanged) and
 * work from local files in the later Windows (Tauri) build.
 */
export function createAppRouter() {
  return createHashRouter([
    {
      element: <AppShell />,
      children: [
        { index: true, element: <DashboardScreen /> },
        { path: 'history', element: <Placeholder titleKey="ui.history.title" /> },
        { path: 'settings', element: <SettingsScreen /> },
        { path: 'account', element: <AccountScreen /> },
        { path: '*', element: <NotFound /> },
      ],
    },
  ]);
}
