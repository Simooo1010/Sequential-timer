import { useEffect, useState } from 'react';

/** Wall-clock time for projected end times, refreshed every 15 s (minute precision is enough). */
export function useWallClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => {
      setNow(Date.now());
    }, 15_000);
    return () => {
      window.clearInterval(id);
    };
  }, []);
  return now;
}
