import { useEffect, useState } from 'react';

/**
 * Wall-clock time for projected end times. A screen that adds a running countdown
 * to it must refresh it as often as the countdown, or the sum drifts.
 */
export function useWallClock(intervalMs = 15_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => {
      setNow(Date.now());
    }, intervalMs);
    return () => {
      window.clearInterval(id);
    };
  }, [intervalMs]);
  return now;
}
