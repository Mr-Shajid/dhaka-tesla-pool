import { useEffect, useRef } from 'react';

// Runs the callback now and then again a few seconds after each run finishes,
// so slow responses never pile up.
export default function usePolling(callback, intervalMs) {
  const latest = useRef(callback);

  useEffect(() => {
    latest.current = callback;
  }, [callback]);

  useEffect(() => {
    let cancelled = false;
    let timer;

    async function tick() {
      try {
        await latest.current();
      } catch {
        // The page shows its own errors.
      }
      if (!cancelled) timer = setTimeout(tick, intervalMs);
    }

    tick();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [intervalMs]);
}