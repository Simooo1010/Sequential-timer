// Set by Vite from package.json (vite.config.ts `define`). The Windows app
// reads the same number (src-tauri/tauri.conf.json "version": "../package.json").
declare const __APP_VERSION__: string;

export function appVersion(): string {
  return __APP_VERSION__;
}
