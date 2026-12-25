import { Injectable } from '@nestjs/common';
import type { CardId, HandoffNote, SessionLineView, TaskId } from '@agent-board/events';
import type { Card, Task, Workspace } from '../domain/card.js';
import type { ChainRules } from '../domain/chain.js';
import { cardSpendUsd, costLimitOf, requireCostRoom } from '../domain/cost.js';
import type { FreshSession, WorkedTask } from '../domain/review.js';
import { freshSessionReason, lastHandoffNote, unstartedFresh } from '../domain/send-back-session.js';
import { CardAccess } from './card-access.js';
import { AgentCatalog, SessionLog, TemplateCatalog, type AgentProfile } from './ports.js';
import type { InstallStep } from './toolchain-ports.js';
import { WorkPlaces, type ServiceStart } from './work-places.js';

/** A fresh session a send-back starts, with the task's last handoff note and an earlier comment it never got. */
export interface FreshStart extends FreshSession {
  readonly handoffNote: HandoffNote | undefined;
  /** The comment of a fresh send-back whose session never ran. */
  readonly earlierComment?: string;
}

/** The tools that write to the worktree. An agent with none of them only reads and reports. */
const FILE_TOOLS = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'];

/** Whether the agent can change files, which makes it the one a rejected chain goes back to. */
export function changesFiles(profile: AgentProfile): boolean {
  return profile.tools.some((tool) => FILE_TOOLS.includes(tool));
}

/** How much a card's sessions may cost in all, in US dollars, and how much they cost so far. */
export class CardCost {
  constructor(
    /** The limit of a card whose own limit the user has not raised, read on each call so a new default applies at once. */
    private readonly defaults: { cardCostUsd(): number },
    private readonly log: SessionLog,
  ) {}

  /** The most this card's sessions may cost in all. */
  limitFor(card: Pick<Card, 'costLimitUsd'>): number {
    return costLimitOf(card, this.defaults.cardCostUsd());
  }

  /** Refuses another session on a card whose sessions already cost more than its limit. */
  requireRoom(card: Card): void {
    requireCostRoom(card.id, cardSpendUsd(this.log.listForCard(card.id)), this.limitFor(card));
  }

  /** What the task's last session run cost, as its `result` said; nothing when none said. */
  lastRunUsd(taskId: TaskId): number | undefined {
    return this.log.lastResult(taskId)?.costUsd;
  }

  /** The card's session lines: when they arrived tells whether a session ever ran. */
  sessionLines(cardId: CardId): SessionLineView[] {
    return this.log.listForCard(cardId);
  }
}

/**
 * What the chain's rules need from outside the domain: the agents that exist, where tasks work, and how much
 * a card may spend.
 */
/** The agents' folders and the chain templates, which the rules for a chain read together. */
@Injectable()
export class Catalogs {
  constructor(
    readonly agents: AgentCatalog,
    readonly templates: TemplateCatalog,
  ) {}
}

@Injectable()
export class ChainPolicy {
  constructor(
    private readonly catalogs: Catalogs,
    private readonly places: WorkPlaces,
    private readonly cards: CardAccess,
    private readonly cost: CardCost,
  ) {}

  /** The most this card's sessions may cost in all. */
  costLimitUsd(card: Pick<Card, 'costLimitUsd'>): number {
    return this.cost.limitFor(card);
  }

  /** Refuses another session on a card whose sessions already cost more than its limit. */
  requireCostRoom(card: Card): void {
    this.cost.requireRoom(card);
  }

  /** Whether the card may still start a session: the server refuses send-backs and answers past its limit. */
  hasCostRoom(card: Card): boolean {
    try {
      this.cost.requireRoom(card);
      return true;
    } catch {
      return false;
    }
  }

  /** The most one run of the agent's tasks may cost now; no limit when none is set, or the agent cannot be read. */
  async taskCostLimitUsd(agent: string): Promise<number | undefined> {
    const profile = await this.catalogs.agents.profile(agent).catch(() => undefined);
    return profile?.taskCostUsd;
  }

  /** Where the task will work, in a new session. Nothing is created until the task is launched. */
  workspace(card: Card, task: Task): Workspace {
    return this.places.plan(card, task, this.cards.newId());
  }

  /**
   * Creates the task's worktree, or makes sure a general card's folder is there; resolves to notes on its setup.
   * `services` are those the project ticked, on which a repo task gets its own databases first.
   */
  prepare(
    card: Card,
    task: WorkedTask,
    installs: readonly InstallStep[] = [],
    services?: ServiceStart,
  ): Promise<string[]> {
    return this.places.prepare(card, task, installs, services);
  }

  /**
   * The fresh session a send-back to `task` starts it in, with why and what its brief needs from history; nothing
   * when it resumes its own session (see `freshSessionReason`). A fresh session that never ran is never resumed: the
   * task starts fresh again, and the brief keeps the comment that session was meant for.
   */
  freshSession(card: Card, task: Task): FreshStart | undefined {
    const history = this.cards.history(card.id);
    const lastRunCostUsd = this.cost.lastRunUsd(task.id);
    const unstarted = unstartedFresh(history, this.cost.sessionLines(card.id), task);
    const facts = {
      history,
      ...(lastRunCostUsd === undefined ? {} : { lastRunCostUsd }),
      ...(unstarted === undefined ? {} : { unstarted }),
    };
    const reason = freshSessionReason(card, task, facts);
    if (reason === undefined) return undefined;
    return {
      reason,
      sessionId: this.cards.newId(),
      // Only a task that finished ever starts fresh, so it has a note.
      handoffNote: lastHandoffNote(history, task.id),
      ...(unstarted === undefined ? {} : { earlierComment: unstarted.comment }),
    };
  }

  /** The commits the task made on its branch, newest first, one line each; nothing for general work. */
  commits(card: Card, task: WorkedTask): Promise<string[] | undefined> {
    return this.places.commits(card, task);
  }

  /** Whether approving the card would publish an empty branch, since its agents committed nothing. */
  madeNoChanges(card: Card): Promise<boolean> {
    return this.places.madeNoChanges(card);
  }

  /**
   * Removes the worktree of every task that ran; their branches, and a general card's folder, stay. Then, in the
   * background, deletes the project's builds those worktrees left in a shared build folder.
   */
  removeWorktrees(card: Card): Promise<void> {
    return this.places.removeWorktrees(card);
  }

  /** While a shared build folder of the card's project is cleaned, resolves once it is done; nothing otherwise. */
  buildFolderOpen(card: Card): Promise<void> | undefined {
    return this.places.buildFolderOpen(card);
  }

  /** The rules for ending one of the card's tasks. Agents that cannot be read count as missing. */
  async rules(card: Card): Promise<ChainRules> {
    const profiles = await this.profiles();
    const names = new Set(profiles.map((p) => p.name));
    const stops = new Map(
      profiles.flatMap((p) => (p.checkpoint === undefined ? [] : [[p.name, p.checkpoint] as const])),
    );
    const templates = new Set((await this.catalogs.templates.list().catch(() => [])).map((t) => t.name));
    const reportWritten = await this.places.reportWritten(card);
    const baseMerged = await this.places.baseMerged(card);
    const editors = new Set(profiles.filter(changesFiles).map((p) => p.name));
    const finders = new Set(profiles.filter((p) => p.makesCards === 'findings').map((p) => p.name));
    return {
      isAgent: (name) => names.has(name),
      changesFiles: (name) => editors.has(name),
      cardsKind: (name) => (finders.has(name) ? 'findings' : 'tickets'),
      checkpointOf: (name) => stops.get(name),
      isTemplate: (name) => templates.has(name),
      workspaceFor: (task) => this.workspace(card, task),
      reportWritten,
      ...(baseMerged === undefined ? {} : { baseMerged }),
    };
  }

  /** Which agents can change files. */
  async canChangeFiles(): Promise<(agent: string) => boolean> {
    const editors = new Set((await this.profiles()).filter(changesFiles).map((p) => p.name));
    return (agent) => editors.has(agent);
  }

  private profiles(): Promise<AgentProfile[]> {
    return this.catalogs.agents.list().catch(() => []);
  }
}
