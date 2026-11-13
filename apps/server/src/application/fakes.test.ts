// In-memory fakes for every port, shared by the application's unit tests. Not a test suite itself.
import type { BoardEvent, CardId, LiveItem, SessionLineSummary, SessionLineView, TaskId } from '@agent-board/events';
import type { Card, Change } from '../domain/card.js';
import { CardAccess } from './card-access.js';
import type { RunListener, RunSpec, SessionLineInput } from './ports.js';
import { AgentCatalog, CardStore, Clock, IdGenerator, LiveFeed, SessionLog, TaskRunner, Workspaces } from './ports.js';
import { TaskLauncher } from './task-launcher.js';
import { TaskSession } from './task-session.js';

export class InMemoryCardStore extends CardStore {
  readonly cards = new Map<CardId, Card>();
  readonly events: BoardEvent[] = [];
  get(id: CardId): Card | undefined {
    return this.cards.get(id);
  }
  list(): Card[] {
    return [...this.cards.values()];
  }
  save(change: Change): void {
    this.cards.set(change.card.id, change.card);
    this.events.push(...change.events);
  }
}

export class InMemorySessionLog extends SessionLog {
  readonly lines: SessionLineView[] = [];
  private seq = 0;
  append(input: SessionLineInput): SessionLineView[] {
    this.seq += 1;
    const views = input.summaries.map((s, i) => ({
      ...s,
      id: `${String(this.seq)}.${String(i)}`,
      taskId: input.taskId,
      at: input.at,
    }));
    this.lines.push(...views.map((v) => ({ ...v, cardId: input.cardId })));
    return views;
  }
  listForCard(cardId: CardId): SessionLineView[] {
    return this.lines.filter((l) => (l as SessionLineView & { cardId: CardId }).cardId === cardId);
  }
  lastResult(taskId: TaskId): SessionLineSummary | undefined {
    return this.lines.filter((l) => l.taskId === taskId && l.kind === 'result').at(-1);
  }
}

export class FixedClock extends Clock {
  now(): string {
    return '2026-11-13T10:00:00.000Z';
  }
}

export class SequentialIds extends IdGenerator {
  private n = 0;
  next(): string {
    this.n += 1;
    return `id-${String(this.n)}`;
  }
}

export class FakeWorkspaces extends Workspaces {
  readonly prepared: { repoPath: string; taskId: TaskId }[] = [];
  prepare(input: { repoPath: string; taskId: TaskId }): Promise<{ worktreePath: string; branch: string }> {
    this.prepared.push(input);
    return Promise.resolve({ worktreePath: `/wt/${input.taskId}`, branch: `task/${input.taskId}` });
  }
}

export class FakeRunner extends TaskRunner {
  readonly started: { spec: RunSpec; listener: RunListener }[] = [];
  start(spec: RunSpec, listener: RunListener): void {
    this.started.push({ spec, listener });
  }
}

export class RecordingFeed extends LiveFeed {
  readonly published: { cardId: CardId; item: LiveItem }[] = [];
  publish(cardId: CardId, item: LiveItem): void {
    this.published.push({ cardId, item });
  }
  subscribe(): () => void {
    return () => undefined;
  }
}

export class FakeAgents extends AgentCatalog {
  role(agent: string): Promise<string> {
    return Promise.resolve(`Role of ${agent}.`);
  }
}

/** Everything wired together the way Nest would, with fakes at every port. */
export interface FakeApp {
  readonly store: InMemoryCardStore;
  readonly log: InMemorySessionLog;
  readonly clock: FixedClock;
  readonly feed: RecordingFeed;
  readonly runner: FakeRunner;
  readonly workspaces: FakeWorkspaces;
  readonly cards: CardAccess;
  readonly session: TaskSession;
  readonly launcher: TaskLauncher;
}

export function fakeApp(): FakeApp {
  const store = new InMemoryCardStore();
  const log = new InMemorySessionLog();
  const clock = new FixedClock();
  const feed = new RecordingFeed();
  const runner = new FakeRunner();
  const workspaces = new FakeWorkspaces();
  const cards = new CardAccess(store, clock, new SequentialIds(), feed);
  const session = new TaskSession(cards, log, clock, feed);
  const launcher = new TaskLauncher(workspaces, new FakeAgents(), runner, session);
  return { store, log, clock, feed, runner, workspaces, cards, session, launcher };
}
