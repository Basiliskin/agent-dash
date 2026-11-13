import type { CardId, LiveItem } from '@agent-board/events';
import { LiveFeed } from '../application/ports.js';

type Listener = (item: LiveItem) => void;

/** Pushes live items to whoever is watching a card right now. Nothing is kept: history comes from the database. */
export class InMemoryLiveFeed extends LiveFeed {
  private readonly listeners = new Map<CardId, Set<Listener>>();

  publish(cardId: CardId, item: LiveItem): void {
    for (const listener of this.listeners.get(cardId) ?? []) listener(item);
  }

  subscribe(cardId: CardId, listener: Listener): () => void {
    const set = this.listeners.get(cardId) ?? new Set<Listener>();
    set.add(listener);
    this.listeners.set(cardId, set);
    return () => {
      set.delete(listener);
      if (set.size === 0) this.listeners.delete(cardId);
    };
  }
}
