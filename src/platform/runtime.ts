import { isTauri } from '@tauri-apps/api/core';

// Where the shared web build runs. The same dist/ build is used by the web
// (Vercel) and by the Windows app (Tauri 2 shell).
export type Runtime = 'web' | 'tauri';

export function currentRuntime(): Runtime {
  return isTauri() ? 'tauri' : 'web';
}

// The Windows app loads its files from the app bundle, so it never needs a
// service worker. A service worker inside the WebView could keep serving old
// files after an app update, so it must stay off there (BUILD-READINESS 9).
export function serviceWorkerAllowed(runtime: Runtime): boolean {
  return runtime === 'web';
}

type ServiceWorkerContainerLike = Pick<ServiceWorkerContainer, 'getRegistrations'>;

// Removes any service worker registration for this origin. Used at start-up
// inside the Windows app as a safety net. Returns the number removed.
export async function removeServiceWorkers(container: ServiceWorkerContainerLike | undefined): Promise<number> {
  if (!container) return 0;
  const registrations = await container.getRegistrations();
  const results = await Promise.all(registrations.map((registration) => registration.unregister()));
  return results.filter(Boolean).length;
}
