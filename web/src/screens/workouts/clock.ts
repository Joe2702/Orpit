import { useEffect, useState } from 'react';

/** The time now, every `ms`, for a clock on screen. */
export function useNow(ms = 1000, on = true): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms, on]);
  return now;
}
