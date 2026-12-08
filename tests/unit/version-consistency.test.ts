import { describe, expect, it } from 'vitest';
import pkg from '../../package.json';
import cargoToml from '../../src-tauri/Cargo.toml?raw';
import tauriConfText from '../../src-tauri/tauri.conf.json?raw';

// No Node type definitions are installed (no new dependency), so the files are
// loaded through Vite imports instead of node:fs.

function cargoVersion(): string {
  const packageSection = /^\[package\]\s*$([\s\S]*?)(?=^\[|(?![\s\S]))/m.exec(cargoToml);
  const match = packageSection?.[1] ? /^version\s*=\s*"([^"]+)"/m.exec(packageSection[1]) : null;
  if (!match?.[1]) throw new Error('No version found in the [package] section of src-tauri/Cargo.toml');
  return match[1];
}

// Tauri lets "version" be a path to a package.json file. The repo uses "../package.json".
function tauriVersion(): string {
  const value = (JSON.parse(tauriConfText) as { version: string }).version;
  if (value === '../package.json') return pkg.version;
  if (value.endsWith('.json')) throw new Error(`Unsupported version path in tauri.conf.json: ${value}`);
  return value;
}

describe('app version consistency', () => {
  it('uses the same version in package.json, Cargo.toml and tauri.conf.json', () => {
    const versions = {
      'package.json': pkg.version,
      'src-tauri/Cargo.toml': cargoVersion(),
      'src-tauri/tauri.conf.json': tauriVersion(),
    };
    const message = `App versions differ: ${Object.entries(versions)
      .map(([file, version]) => `${file}=${version}`)
      .join(', ')}`;
    expect(new Set(Object.values(versions)).size, message).toBe(1);
  });
});
