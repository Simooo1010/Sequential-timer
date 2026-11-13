import { describe, expect, it } from 'vitest';
import pkg from '../../package.json' with { type: 'json' };
import tauriConf from '../../src-tauri/tauri.conf.json' with { type: 'json' };
import { appVersion } from '../../src/platform/version';

describe('app version (step 4d)', () => {
  it('comes from package.json', () => {
    expect(appVersion()).toBe(pkg.version);
    expect(appVersion()).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('is the same number in the Windows app', () => {
    expect(tauriConf.version).toBe('../package.json');
  });
});
