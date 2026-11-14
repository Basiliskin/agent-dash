import { Injectable } from '@nestjs/common';
import type { Card, Task, Workspace } from '../domain/card.js';
import type { ChainRules } from '../domain/chain.js';
import { cardSpendUsd, requireCostRoom } from '../domain/cost.js';
import type { WorkedTask } from '../domain/review.js';
import { CardAccess } from './card-access.js';
import { AgentCatalog, SessionLog, type AgentProfile } from './ports.js';
import { WorkPlaces } from './work-places.js';

/** The tools that write to the worktree. An agent with none of them only reads and reports. */
const FILE_TOOLS = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'];

/** Whether the agent can change files, which makes it the one a rejected chain goes back to. */
export function changesFiles(profile: AgentProfile): boolean {
  return profile.tools.some((tool) => FILE_TOOLS.includes(tool));
}

/** How much one card's sessions may cost in all, in US dollars, and how much they cost so far. */
export class CardCost {
  constructor(
    readonly limitUsd: number,
    private readonly log: SessionLog,
  ) {}

  /** Refuses another session on a card whose sessions already cost more than the limit. */
  requireRoom(cardId: string): void {
    requireCostRoom(cardId, cardSpendUsd(this.log.listForCard(cardId)), this.limitUsd);
  }
}

/**
 * What the chain's rules need from outside the domain: the agents that exist, where tasks work, and how much
 * a card may spend.
 */
@Injectable()
export class ChainPolicy {
  constructor(
    private readonly agents: AgentCatalog,
    private readonly places: WorkPlaces,
    private readonly cards: CardAccess,
    private readonly cost: CardCost,
  ) {}

  /** The most one card's sessions may cost in all. */
  get cardCostLimitUsd(): number {
    return this.cost.limitUsd;
  }

  /** Refuses another session on a card whose sessions already cost more than the limit. */
  requireCostRoom(cardId: string): void {
    this.cost.requireRoom(cardId);
  }

  /** Where the task will work, in a new session. Nothing is created until the task is launched. */
  workspace(card: Card, task: Task): Workspace {
    return this.places.plan(card, task, this.cards.newId());
  }

  /** Creates the task's worktree, or makes sure a general card's folder is there. */
  prepare(card: Card, task: WorkedTask): Promise<void> {
    return this.places.prepare(card, task);
  }

  /** Removes the worktree of every task that ran; their branches, and a general card's folder, stay. */
  removeWorktrees(card: Card): Promise<void> {
    return this.places.removeWorktrees(card);
  }

  /** The rules for ending one of the card's tasks. Agents that cannot be read count as missing. */
  async rules(card: Card): Promise<ChainRules> {
    const names = new Set((await this.profiles()).map((p) => p.name));
    const reportWritten = await this.places.reportWritten(card);
    return {
      isAgent: (name) => names.has(name),
      workspaceFor: (task) => this.workspace(card, task),
      reportWritten,
    };
  }

  /** Which agents can change files. */
  async canChangeFiles(): Promise<(agent: string) => boolean> {
    const editors = new Set((await this.profiles()).filter(changesFiles).map((p) => p.name));
    return (agent) => editors.has(agent);
  }

  private profiles(): Promise<AgentProfile[]> {
    return this.agents.list().catch(() => []);
  }
}
