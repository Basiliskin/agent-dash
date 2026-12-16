import type { CardDetailView, CardTileView } from '@agent-board/events';
import type { BoardApi } from './board-api.js';

/** A card tile in the given column, with an id that starts with `id`. */
export function tile(id: string, column: CardTileView['column'], extra: Partial<CardTileView> = {}): CardTileView {
  return {
    id: `${id}-0000-0000`,
    title: `Card ${id}`,
    column,
    work: 'repo',
    chain: [],
    costUsd: 0,
    costLimitUsd: 5,
    updatedAt: '2026-12-04T00:00:00.000Z',
    ...extra,
  };
}

/** A card's detail: a builder that is done and a reviewer that is pending. */
export function detail(extra: Partial<CardDetailView> = {}): CardDetailView {
  return {
    id: 'abc12345-0000-0000',
    title: 'Remove an item',
    column: 'running',
    work: 'repo',
    chain: [],
    goal: 'Add removeItem',
    tasks: [
      {
        id: 't1',
        agent: 'builder',
        title: 'Build it',
        status: 'done',
        handoffNote: { done: 'Added it', found: 'Nothing', left: 'Nothing', risks: 'None' },
      },
      { id: 't2', agent: 'reviewer', title: 'Review it', status: 'pending' },
    ],
    sessionLines: [],
    costUsd: 0.5,
    costLimitUsd: 5,
    attachments: [],
    ...extra,
  };
}

/** A board that answers GETs from `routes` and records every POST, answering it with the card it names. */
/** `made` is the column `POST /cards` answers with: Ready when the project's Backlog setting started the card. */
export function fakeBoard(
  routes: Record<string, unknown>,
  made: 'backlog' | 'ready' = 'backlog',
): {
  api: BoardApi;
  posts: { path: string; body: unknown }[];
} {
  const posts: { path: string; body: unknown }[] = [];
  const api: BoardApi = {
    get: <T>(path: string) => {
      if (!(path in routes)) return Promise.reject(new Error(`No route ${path}`));
      return Promise.resolve(routes[path] as T);
    },
    post: <T>(path: string, body?: unknown) => {
      posts.push({ path, body });
      if (path === '/projects') return Promise.resolve({ id: 'new-project', ...(body as object) } as T);
      const id = path.split('/')[2] ?? 'new-card';
      const column = path === '/cards' ? made : 'ready';
      return Promise.resolve({ id, title: 'Card', column, work: 'repo', chain: [] } as T);
    },
  };
  return { api, posts };
}
