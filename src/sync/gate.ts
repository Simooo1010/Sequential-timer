/**
 * One sync pass at a time, and a way to stop sync and wait for the pass in
 * progress (account deletion, step 5e). Pure; no timers.
 */
export class SyncGate {
  private current: Promise<unknown> | null = null;
  private pauses = 0;

  get running(): boolean {
    return this.current !== null;
  }

  /** Run `pass` unless another pass runs or sync is paused; then returns null without running it. */
  async run<T>(pass: () => Promise<T>): Promise<T | null> {
    if (this.pauses > 0 || this.current) return null;
    const promise = pass();
    this.current = promise;
    try {
      return await promise;
    } finally {
      this.current = null;
    }
  }

  /** Stop new passes and wait for the running one. Returns the function that allows passes again. */
  async pause(): Promise<() => void> {
    this.pauses++;
    if (this.current) await this.current.catch(() => undefined);
    let resumed = false;
    return () => {
      if (resumed) return;
      resumed = true;
      this.pauses--;
    };
  }
}
