import { Injectable } from '@nestjs/common';
import type { CardFlag, FleetTaskView, SessionLineView, StuckReason } from '@agent-board/events';
import type { Card, Task } from '../domain/card.js';
import { activeTask, currentRunMs } from '../domain/control.js';
import { cardSpendUsd } from '../domain/cost.js';
import { latestActivity, quietMs, stuckReason, turnCount } from '../domain/stuck.js';
import { CardAccess } from './card-access.js';
import { CardCost } from './chain-policy.js';
import { SessionLog } from './ports.js';

/** When a running task looks stuck: after this many quiet minutes, or this many identical tool calls in a row. */
export class StuckSettings {
  constructor(
    readonly quietMinutes: number,
    readonly repeats: number,
  ) {}
}

/** Watches running and paused tasks for the Fleet page and the board's badges. Worked out from stored history. */
@Injectable()
export class TaskWatch {
  constructor(
    private readonly cards: CardAccess,
    private readonly log: SessionLog,
    private readonly settings: StuckSettings,
    private readonly cost: CardCost,
  ) {}

  /** Every running and paused task, oldest card first. */
  fleet(): FleetTaskView[] {
    return this.cards.all().flatMap((card) => {
      const row = this.row(card);
      return row ? [row] : [];
    });
  }

  /** What the board's tile shows of the card's running or paused task: its badge, how long it ran, its last tool call. */
  glance(card: Card): { flag?: CardFlag; runMs?: number; now?: string } {
    const row = this.row(card);
    if (!row) return {};
    const flag = row.status === 'paused' ? 'paused' : row.stuck === undefined ? undefined : 'looks_stuck';
    const { now } = row;
    return { runMs: row.runMs, ...(flag === undefined ? {} : { flag }), ...(now === undefined ? {} : { now }) };
  }

  private row(card: Card): FleetTaskView | undefined {
    const task = watchedTask(card);
    if (!task) return undefined;
    const { at } = this.cards.context();
    const cardLines = this.log.listForCard(card.id);
    const lines = cardLines.filter((l) => l.taskId === task.id);
    const run = task.status === 'running' ? currentRunMs(this.cards.history(card.id), task.id, at) : 0;
    const quiet = quietMs(lines, run, at);
    const stuck = task.status === 'running' ? this.stuck(lines, quiet) : undefined;
    return {
      ...{ cardId: card.id, cardTitle: card.title, taskId: task.id, agent: task.agent, status: task.status },
      ...{ taskTitle: task.title, step: card.tasks.findIndex((t) => t.id === task.id) + 1, steps: card.tasks.length },
      ...latestActivity(lines),
      ...(task.resumeRequestedAt === undefined ? {} : { resumeRequested: true }),
      ...{
        runMs: (task.ranMs ?? 0) + run,
        turns: turnCount(lines),
        cardCostUsd: cardSpendUsd(cardLines),
        cardCostLimitUsd: this.cost.limitFor(card),
        quietMs: quiet,
      },
      ...(stuck === undefined ? {} : { stuck }),
    };
  }

  private stuck(lines: readonly SessionLineView[], quiet: number): StuckReason | undefined {
    const { quietMinutes, repeats } = this.settings;
    return stuckReason(lines, quiet, { quietMs: quietMinutes * 60_000, repeats });
  }
}

/** The card's running or paused task, if it has one. */
function watchedTask(card: Card): (Task & { status: 'running' | 'paused' }) | undefined {
  const task = card.column === 'running' ? activeTask(card) : undefined;
  return task?.status === 'running' || task?.status === 'paused' ? { ...task, status: task.status } : undefined;
}
