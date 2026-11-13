import { describe, expect, it } from 'vitest';
import type { LiveItem } from '@agent-board/events';
import { InMemoryLiveFeed } from './in-memory-live-feed.js';

const ITEM: LiveItem = { type: 'card_changed', column: 'running' };

describe(InMemoryLiveFeed.name, () => {
  it('delivers items only to that card’s subscribers until they unsubscribe', () => {
    const feed = new InMemoryLiveFeed();
    const a: LiveItem[] = [];
    const b: LiveItem[] = [];
    const other: LiveItem[] = [];
    const stopA = feed.subscribe('c1', (i) => a.push(i));
    const stopB = feed.subscribe('c1', (i) => b.push(i));
    feed.subscribe('c2', (i) => other.push(i));

    feed.publish('c1', ITEM);
    stopA();
    feed.publish('c1', ITEM);
    stopB();
    feed.publish('c1', ITEM);
    feed.publish('nobody', ITEM);

    expect([a.length, b.length, other.length]).toEqual([1, 2, 0]);
  });
});
