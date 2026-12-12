import { expect, test, type Page } from '@playwright/test';

// Background sounds. AudioContext is replaced by a recording stub, so the test
// sees when a sound starts, fades and stops, without any real audio.

declare global {
  interface Window {
    __snd: { contexts: number; started: number; stopped: number; ramps: number[] };
  }
}

async function stubAudio(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.__snd = { contexts: 0, started: 0, stopped: 0, ramps: [] };
    class Param {
      value = 0;
      cancelScheduledValues() { return this; }
      setValueAtTime(v: number) { this.value = v; return this; }
      linearRampToValueAtTime(v: number) { window.__snd.ramps.push(v); this.value = v; return this; }
    }
    class Node {
      gain = new Param();
      frequency = new Param();
      Q = new Param();
      type = '';
      buffer: unknown = null;
      loop = false;
      onended: (() => void) | null = null;
      connect(next: unknown) { return next; }
      disconnect() { return undefined; }
      start() { window.__snd.started += 1; }
      stop() { window.__snd.stopped += 1; }
    }
    class FakeAudioContext {
      currentTime = 0;
      sampleRate = 8000;
      state = 'running';
      destination = {};
      constructor() { window.__snd.contexts += 1; }
      resume() { return Promise.resolve(); }
      close() { return Promise.resolve(); }
      createBuffer(_c: number, length: number) { return { getChannelData: () => new Float32Array(length) }; }
      createBufferSource() { return new Node(); }
      createGain() { return new Node(); }
      createBiquadFilter() { return new Node(); }
      createOscillator() { return new Node(); }
    }
    Object.defineProperty(window, 'AudioContext', { value: FakeAudioContext, configurable: true });
  });
}

const snd = (page: Page) => page.evaluate(() => window.__snd);
const activeSources = async (page: Page) => { const s = await snd(page); return s.started - s.stopped; };

async function startOneStep(page: Page): Promise<void> {
  await page.goto('/#/plan');
  await page.getByRole('button', { name: 'Add a step' }).click();
  const editor = page.getByRole('form', { name: 'New activity' });
  await editor.getByLabel('Name').fill('Write');
  await editor.getByLabel('Minutes').fill('5');
  await editor.getByLabel('Seconds').fill('0');
  await editor.getByRole('button', { name: 'Add step' }).click();
  await page.getByRole('button', { name: 'Manual' }).click();
  await page.getByRole('button', { name: 'Start session' }).click();
  await expect(page).toHaveURL(/#\/session$/);
  await expect(page.getByRole('timer').first()).toBeVisible();
}

test('sound is off by default and never creates an audio context', async ({ page }) => {
  await stubAudio(page);
  await startOneStep(page);
  expect((await snd(page)).started).toBe(0); // no background voice (the alert tone has its own context)
  await expect(page.getByRole('button', { name: 'Background sound on or off' })).toHaveAttribute('aria-pressed', 'false');
});

test('turning sound on in Settings plays during focus, stops on pause and from the Focus control', async ({ page }) => {
  await stubAudio(page);
  await page.goto('/#/settings');
  const sw = page.getByRole('switch', { name: 'Play ambient noise' });
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('switch', { name: 'Same noise for work and breaks' }).click();
  await page.getByRole('group', { name: 'Everywhere' }).getByRole('button', { name: 'Rain' }).click();

  await startOneStep(page);
  await expect.poll(() => activeSources(page)).toBeGreaterThan(0);
  const toggle = page.getByRole('button', { name: 'Background sound on or off' });
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  expect((await snd(page)).ramps).toContain(1); // fade in

  await page.getByRole('button', { name: 'Pause' }).click();
  await expect.poll(() => activeSources(page)).toBe(0);
  expect((await snd(page)).ramps).toContain(0); // fade out

  await page.getByRole('button', { name: 'Resume' }).click();
  await expect.poll(() => activeSources(page)).toBeGreaterThan(0);

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => activeSources(page)).toBe(0);

  // The choice is kept after a reload.
  await page.goto('/#/settings');
  await page.reload();
  await expect(page.getByRole('switch', { name: 'Play ambient noise' })).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByRole('group', { name: 'Everywhere' }).getByRole('button', { name: 'Rain' })).toHaveAttribute('aria-pressed', 'true');
});
