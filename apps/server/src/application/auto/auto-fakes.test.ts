// Auto's fakes and card builders, shared by its unit tests. Not a test suite itself.
import type { CommandBus } from '@nestjs/cqrs';
import type { AutoSettingSaved, BoardEvent, ChainStep } from '@agent-board/events';
import { createCard, moveCardToReady, nextTask, startCard, type Card } from '../../domain/card.js';
import { finishTask, type ChainRules } from '../../domain/chain.js';
import { AnswerQuestionsCommand, AnswerQuestionsHandler } from '../answer-questions.js';
import { fakeApp, settle, type FakeApp } from '../fakes.test.js';
import {
  ApproveCardCommand,
  ApproveCardHandler,
  RejectCardCommand,
  RejectCardHandler,
  SendBackExtras,
  WorkKeeping,
} from '../review-card.js';
import { MergePullRequestCommand, MergePullRequestHandler } from '../merge-pull-request.js';
import { UpdatePullRequestCommand, UpdatePullRequestHandler } from '../update-pull-request.js';
import { AutoReplies } from './auto-replies.js';
import { AutoSender } from './auto-sender.js';
import { AutoState, PullRequestStatuses } from './auto-state.js';
import { AutoSettingStore, Timers } from './ports.js';

export const HANDOFF = '## Done\nA\n## Found\nB\n## Left\nC\n## Risks\nD';
const ASK = '## Questions\n1. Slim sidebar? For example icons only.\nRecommended: No';
export const BUILDER: ChainStep[] = [{ agent: 'builder', title: 'Build' }];

export class InMemoryAutoSetting extends AutoSettingStore {
  readonly events: AutoSettingSaved[] = [];
  private value = true;
  on(): boolean {
    return this.value;
  }
  save(event: AutoSettingSaved): void {
    this.value = event.to;
    this.events.push(event);
  }
}

/** Timers that run only when a test lets time pass. */
export class ManualTimers extends Timers {
  readonly waits: { ms: number; run: () => void; cancelled: boolean }[] = [];
  after(ms: number, run: () => void): () => void {
    const wait = { ms, run, cancelled: false };
    this.waits.push(wait);
    return () => {
      wait.cancelled = true;
    };
  }
  live(ms: number): { ms: number; run: () => void; cancelled: boolean }[] {
    return this.waits.filter((w) => !w.cancelled && w.ms === ms);
  }
  /** Runs every wait of `ms` still live, as if that long passed, and lets what they started settle. */
  async pass(ms: number): Promise<void> {
    for (const wait of this.live(ms)) {
      wait.cancelled = true;
      wait.run();
    }
    await idle();
  }
}

export async function idle(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await settle();
}

export interface AutoApp extends FakeApp {
  readonly setting: InMemoryAutoSetting;
  readonly timers: ManualTimers;
  readonly state: AutoState;
  readonly replies: AutoReplies;
}

/** The fake app with Auto on in Settings, its timers run by hand, and its replies sent through the real handlers. */
export function autoApp(): AutoApp {
  const app = fakeApp();
  const setting = new InMemoryAutoSetting();
  const timers = new ManualTimers();
  const conflicts = new PullRequestStatuses(app.publisher);
  const state = new AutoState(app.cards, setting, app.policy, conflicts);
  const handlers = handlersOf(app);
  const bus = {
    execute: (command: object) => {
      const found = handlers.find(([type]) => command instanceof type);
      if (!found) throw new Error('no handler');
      return found[1](command as never);
    },
  } as unknown as CommandBus;
  const replies = new AutoReplies(app.cards, state, new AutoSender(app.cards, bus), timers);
  return { ...app, setting, timers, state, replies };
}

function handlersOf(app: FakeApp): [abstract new (...args: never[]) => object, (c: never) => Promise<unknown>][] {
  const keeping = new WorkKeeping(app.publisher, app.attachments, app.tickets, app.setup);
  const approve = new ApproveCardHandler(app.cards, keeping, app.policy, app.scheduler);
  const extras = new SendBackExtras(app.attachments, app.drafting);
  const reject = new RejectCardHandler(app.cards, app.scheduler, app.policy, extras);
  const answer = new AnswerQuestionsHandler(app.cards, app.scheduler, app.policy, app.attachments);
  const update = new UpdatePullRequestHandler(app.cards, app.publisher, app.policy, app.scheduler);
  const merge = new MergePullRequestHandler(app.cards, app.publisher, app.chains, app.projectStore);
  return [
    [ApproveCardCommand, (c: ApproveCardCommand) => approve.execute(c)],
    [RejectCardCommand, (c: RejectCardCommand) => reject.execute(c)],
    [AnswerQuestionsCommand, (c: AnswerQuestionsCommand) => answer.execute(c)],
    [UpdatePullRequestCommand, (c: UpdatePullRequestCommand) => update.execute(c)],
    [MergePullRequestCommand, (c: MergePullRequestCommand) => merge.execute(c)],
  ] as never;
}

/** A one-task card whose builder ended with `resultText`: finished, asking, or failed. */
export function stopped(app: AutoApp, outcome: 'finished' | 'asks' | 'fails' = 'finished'): Card {
  const { cards, launcher } = app;
  const work = { kind: 'repo', repoPath: '/repo' } as const;
  const created = cards.save(createCard({ title: 'T', goal: 'G', work, tasks: BUILDER }, cards.context()));
  const ready = cards.save(moveCardToReady(created, cards.context()));
  const running = cards.save(
    startCard(ready, { ...launcher.plan(ready, nextTask(ready)), sessionId: 'session-1' }, cards.context()),
  );
  const rules = {
    isAgent: () => true,
    workspaceFor: () => launcher.plan(ready, nextTask(ready)),
    reportWritten: false,
  };
  const result =
    outcome === 'fails'
      ? ({ kind: 'failed', reason: { kind: 'turn_limit', turns: 61, limit: 60 } } as const)
      : ({ kind: 'succeeded', resultText: outcome === 'asks' ? ASK : HANDOFF } as const);
  return cards.save(finishTask(running, result, cards.context(), rules));
}

export function events(app: AutoApp, type: BoardEvent['type']): BoardEvent[] {
  return app.store.events.filter((e) => e.type === type);
}

export const RULES: ChainRules = {
  isAgent: () => true,
  workspaceFor: () => ({ sessionId: 's', worktreePath: '/w', branch: 'b' }),
  reportWritten: false,
};

export const SAVED: AutoSettingSaved = {
  id: 'e',
  type: 'settings.auto_saved',
  at: 'now',
  actor: { kind: 'user' },
  from: true,
  to: true,
};

/** The card's running task, such as the one resolving conflicts, finishes with a handoff: the chain is done. */
export function finishRunning(app: AutoApp, id: string): Card {
  const running = app.cards.load(id);
  return app.cards.save(finishTask(running, { kind: 'succeeded', resultText: HANDOFF }, app.cards.context(), RULES));
}
