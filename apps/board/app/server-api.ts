import type { AgentView, CapacityView, CardDetailView, CardSummaryView } from '@agent-board/events';

/** The NestJS server. The board holds no rules: it only calls these endpoints. */
const SERVER_URL = process.env['NEXT_PUBLIC_SERVER_URL'] ?? 'http://localhost:3001';

interface ServerApi {
  board(): Promise<CardSummaryView[]>;
  card(id: string): Promise<CardDetailView>;
  createCard(input: NewCardInput): Promise<CardSummaryView>;
  moveToReady(id: string): Promise<CardSummaryView>;
  approve(id: string): Promise<CardSummaryView>;
  reject(id: string, comment: string): Promise<CardSummaryView>;
  agents(): Promise<AgentView[]>;
  capacity(): Promise<CapacityView>;
  liveUrl(id: string): string;
}

export interface NewCardInput {
  readonly title: string;
  readonly goal: string;
  readonly agent: string;
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${SERVER_URL}${path}`, {
    ...init,
    headers: { 'content-type': 'application/json' },
  });
  const body = (await response.json()) as T & { message?: string };
  if (!response.ok) throw new Error(body.message ?? `Server answered ${String(response.status)}`);
  return body;
}

export const serverApi: ServerApi = {
  board: () => call('/cards'),
  card: (id) => call(`/cards/${id}`),
  createCard: (input) => call('/cards', { method: 'POST', body: JSON.stringify(input) }),
  moveToReady: (id) => call(`/cards/${id}/ready`, { method: 'POST' }),
  approve: (id) => call(`/cards/${id}/approve`, { method: 'POST' }),
  reject: (id, comment) => call(`/cards/${id}/reject`, { method: 'POST', body: JSON.stringify({ comment }) }),
  agents: () => call('/agents'),
  capacity: () => call('/capacity'),
  liveUrl: (id) => `${SERVER_URL}/cards/${id}/live`,
};
