'use client';

import { useSyncExternalStore } from 'react';
import { PHONE_QUERY } from '../lib/board';

function subscribe(changed: () => void): () => void {
  const query = window.matchMedia(PHONE_QUERY);
  query.addEventListener('change', changed);
  return () => {
    query.removeEventListener('change', changed);
  };
}

/** Whether the window is a phone's width, kept up to date as it turns or resizes; false while rendering on the server. */
export function usePhone(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(PHONE_QUERY).matches,
    () => false,
  );
}

/**
 * On a phone, scrolls the page to the first element matching `selector`: where a list stands above what was picked
 * from it, so the pick shows. Elsewhere it does nothing, as the two stand side by side.
 */
export function scrollToOnPhone(selector: string): void {
  if (!window.matchMedia(PHONE_QUERY).matches) return;
  document.querySelector(selector)?.scrollIntoView({ block: 'start' });
}
