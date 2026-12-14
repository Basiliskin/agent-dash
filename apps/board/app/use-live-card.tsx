'use client';

import { useEffect, useState } from 'react';
import type { CardDetailView, LiveItem } from '@agent-board/events';
import { applyLiveItem } from '../lib/card-detail';
import { serverApi } from './server-api';

/** The card, with new session lines added as they arrive and the whole card loaded again when it moves. */
export function useLiveCard(id: string): { card?: CardDetailView; error?: string } {
  const [card, setCard] = useState<CardDetailView>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    const load = () => {
      serverApi.card(id).then(setCard, (e: unknown) => {
        setError(String(e));
      });
    };
    const source = new EventSource(serverApi.liveUrl(id));
    // After the stream drops and reconnects, load the card again, so nothing sent in the gap is missed.
    let opened = false;
    source.onopen = () => {
      if (opened) load();
      opened = true;
    };
    source.onmessage = (message: MessageEvent<string>) => {
      const item = JSON.parse(message.data) as LiveItem;
      setCard((current) => (current ? applyLiveItem(current, item).card : current));
      if (item.type === 'card_changed') load();
    };
    load();
    return () => {
      source.close();
    };
  }, [id]);
  return { ...(card ? { card } : {}), ...(error === undefined ? {} : { error }) };
}
