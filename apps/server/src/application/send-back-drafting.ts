import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import type { CardId, TaskId } from '@agent-board/events';
import type { Card, Task } from '../domain/card.js';
import {
  buildSendBackPrompt,
  draftsInProgress,
  readSendBackDraft,
  requestSendBackDraft,
  sendBackDrafted,
  shouldDraftSendBack,
  type DraftOutcome,
} from '../domain/send-back-draft.js';
import { CardAccess } from './card-access.js';
import { ChainPolicy } from './chain-policy.js';
import { SessionLog } from './ports.js';
import { SendBackDrafter } from './sessions/ports.js';

/**
 * Send-back drafts: when a task fails in a way the user can send back, a one-turn session writes the comment from
 * the failed session and the earlier tasks' handoff notes, and the board puts it in the comment box. It runs at once,
 * outside the slots and the card's cost limit; a draft still being written when the server starts is written again.
 */
@Injectable()
export class SendBackDrafting implements OnApplicationBootstrap {
  constructor(
    private readonly cards: CardAccess,
    private readonly log: SessionLog,
    private readonly policy: ChainPolicy,
    private readonly drafter: SendBackDrafter,
  ) {
    cards.onTaskFailed((cardId, taskId) => void this.request(cardId, taskId));
  }

  onApplicationBootstrap(): void {
    for (const { card, task, draftId } of draftsInProgress(this.cards.all())) void this.write(card, task, draftId);
  }

  /** Asks for the failed task's draft if it gets one, and writes it. Resolves once it is recorded; never rejects. */
  async request(cardId: CardId, taskId: TaskId): Promise<void> {
    const card = this.cards.load(cardId);
    const task = card.tasks.find((t) => t.id === taskId);
    if (!task || !shouldDraftSendBack(card, task) || !this.hasCostRoom(card)) return;
    const { draftId, ...change } = requestSendBackDraft(card, task, this.cards.context());
    await this.write(this.cards.save(change), task, draftId);
  }

  /** The server would refuse the send-back of a card over its cost limit, so no draft is written for it. */
  private hasCostRoom(card: Card): boolean {
    try {
      this.policy.requireCostRoom(card);
      return true;
    } catch {
      return false;
    }
  }

  private async write(card: Card, task: Task, draftId: string): Promise<void> {
    const outcome = await this.draft(card, task).catch((error: unknown): DraftOutcome => ({
      kind: 'failed',
      message: messageOf(error),
    }));
    try {
      const ref = { taskId: task.id, draftId };
      this.cards.save(sendBackDrafted(this.cards.load(card.id), ref, outcome, this.cards.context()));
    } catch {
      // A draft that cannot be recorded leaves the comment box empty, as a failed one does.
    }
  }

  private async draft(card: Card, task: Task): Promise<DraftOutcome> {
    const lines = this.log.listForCard(card.id).filter((l) => l.taskId === task.id);
    const answer = await this.drafter.draft(buildSendBackPrompt({ card, task, lines }));
    try {
      return { kind: 'written', comment: readSendBackDraft(answer.text), costUsd: answer.costUsd };
    } catch (error) {
      return { kind: 'failed', message: messageOf(error), costUsd: answer.costUsd };
    }
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
