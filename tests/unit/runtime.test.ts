import { afterEach, describe, expect, it } from 'vitest';
import { currentRuntime, removeServiceWorkers, serviceWorkerAllowed } from '../../src/platform/runtime';

const g = globalThis as { isTauri?: boolean };

afterEach(() => {
  delete g.isTauri;
});

describe('runtime detection', () => {
  it('is web when the Tauri global is missing', () => {
    expect(currentRuntime()).toBe('web');
  });

  it('is tauri when the Tauri shell sets its global', () => {
    g.isTauri = true;
    expect(currentRuntime()).toBe('tauri');
  });
});

describe('service worker policy', () => {
  it('allows a service worker only on the web', () => {
    expect(serviceWorkerAllowed('web')).toBe(true);
    expect(serviceWorkerAllowed('tauri')).toBe(false);
  });

  it('removes every registration and counts the ones removed', async () => {
    const calls: string[] = [];
    const registration = (name: string, ok: boolean) => ({
      unregister: () => {
        calls.push(name);
        return Promise.resolve(ok);
      },
    });
    const container = {
      getRegistrations: () => Promise.resolve([registration('a', true), registration('b', false)] as unknown as ServiceWorkerRegistration[]),
    };
    await expect(removeServiceWorkers(container)).resolves.toBe(1);
    expect(calls).toEqual(['a', 'b']);
  });

  it('does nothing when the WebView has no service worker support', async () => {
    await expect(removeServiceWorkers(undefined)).resolves.toBe(0);
  });
});
