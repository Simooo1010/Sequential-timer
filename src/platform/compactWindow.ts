import { getCurrentWindow, LogicalSize, PhysicalPosition, PhysicalSize } from '@tauri-apps/api/window';

// Compact mode of the Windows app (build step 4b). The same main window
// becomes a small always-on-top window and later returns to its old size and
// place. One window means one heartbeat and one alert path (no second WebView).

export const COMPACT_SIZE = { width: 340, height: 210 } as const;
export const COMPACT_MIN_SIZE = { width: 280, height: 170 } as const;
/** Same as the main window in src-tauri/tauri.conf.json. */
export const FULL_MIN_SIZE = { width: 360, height: 480 } as const;
export const FULL_DEFAULT_SIZE = { width: 1200, height: 760 } as const;

export interface SavedFrame {
  width: number;
  height: number;
  x: number;
  y: number;
  maximized: boolean;
}

const KEY = 'sequential-timer.compact-frame';

function readSaved(): SavedFrame | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<SavedFrame>;
    const ok = ['width', 'height', 'x', 'y'].every((k) => Number.isFinite(v[k as keyof SavedFrame])) && typeof v.maximized === 'boolean';
    return ok ? (v as SavedFrame) : null;
  } catch {
    return null;
  }
}

function writeSaved(frame: SavedFrame | null): void {
  try {
    if (frame) sessionStorage.setItem(KEY, JSON.stringify(frame));
    else sessionStorage.removeItem(KEY);
  } catch {
    // Storage blocked: the window then returns to the default size.
  }
}

/** Switch the main window to compact mode. Keeps the first saved frame if called twice. */
export async function enterCompact(): Promise<void> {
  const w = getCurrentWindow();
  if (!readSaved()) {
    const maximized = await w.isMaximized();
    const size = await w.innerSize();
    const position = await w.outerPosition();
    writeSaved({ width: size.width, height: size.height, x: position.x, y: position.y, maximized });
  }
  if (await w.isMaximized()) await w.unmaximize();
  await w.setMinSize(new LogicalSize(COMPACT_MIN_SIZE.width, COMPACT_MIN_SIZE.height));
  await w.setSize(new LogicalSize(COMPACT_SIZE.width, COMPACT_SIZE.height));
  await w.setAlwaysOnTop(true);
}

/** Return the main window to its saved size and place, not on top. */
export async function exitCompact(): Promise<void> {
  const w = getCurrentWindow();
  const saved = readSaved();
  await w.setAlwaysOnTop(false);
  await w.setMinSize(new LogicalSize(FULL_MIN_SIZE.width, FULL_MIN_SIZE.height));
  if (saved) {
    await w.setSize(new PhysicalSize(saved.width, saved.height));
    await w.setPosition(new PhysicalPosition(saved.x, saved.y));
    if (saved.maximized) await w.maximize();
  } else {
    await w.setSize(new LogicalSize(FULL_DEFAULT_SIZE.width, FULL_DEFAULT_SIZE.height));
  }
  writeSaved(null);
}
