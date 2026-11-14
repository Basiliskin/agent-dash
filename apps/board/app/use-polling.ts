'use client';

import { useCallback, useEffect, useState } from 'react';

/** How often the board's pages refresh from the server. */
const REFRESH_MS = 2000;

/** Calls `refresh` now and every two seconds while the page is open. Pass a stable function (useCallback). */
export function usePolling(refresh: () => void): void {
  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    return () => {
      clearInterval(timer);
    };
  }, [refresh]);
}

/** The last server call's error message: `fail` records one, `clear` removes it before the next action. */
export function useServerError(): { error: string | undefined; fail: (e: unknown) => void; clear: () => void } {
  const [error, setError] = useState<string>();
  const fail = useCallback((e: unknown) => {
    setError(String(e));
  }, []);
  const clear = useCallback(() => {
    setError(undefined);
  }, []);
  return { error, fail, clear };
}
