'use client';

import { useEffect } from 'react';
import { hashPick } from '../lib/jump';

/**
 * Picks what the page's hash names, such as `/agents#builder` from Jump, when the page opens and whenever the hash
 * changes. The hash is then cleared, so jumping to the same one again picks it again.
 */
export function useHashPick(pick: (picked: string) => void): void {
  useEffect(() => {
    const read = () => {
      const picked = hashPick(window.location.hash);
      if (picked === undefined) return;
      pick(picked);
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    };
    read();
    window.addEventListener('hashchange', read);
    return () => {
      window.removeEventListener('hashchange', read);
    };
  }, [pick]);
}
