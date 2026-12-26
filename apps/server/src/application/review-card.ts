import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CardId, CardSummaryView, CardWork, CheckpointRecord } from '@agent-board/events';
import { Injectable } from '@nestjs/common';
import type { Card, Change, EventContext, HeldStart, SendBackBrief, Task } from '../domain/card.js';
import type { ProjectChange } from '../domain/project.js';
import { DomainError } from '../domain/card.js';
import {
  atCheckpoint,
  checkpointNote,
  passCheckpoint,
  stopAtCheckpoint,
  taskAfterCheckpoint,
} from '../domain/checkpoint.js';
import {
  approveCard,
  branchOf,
  continueChain,
  inFreshSession,
  pullRequestText,
  rejectCard,
  rejectionTarget,
  withLessonRequest,
  taskToApprove,
  taskToContinueWith,
} from '../domain/review.js';
import { neverStarted } from '../domain/control.js';
import { askAgentToFix } from '../domain/fix.js';
import { buildFixPrompt, buildRejectionPrompt, buildSendBackNote } from '../domain/task-prompt.js';
import { Attachments } from './attachments.js';
import { CardAccess } from './card-access.js';
import { ChainPolicy, type FreshStart } from './chain-policy.js';
import { toSummaryView } from './card-views.js';
import { LessonDrafting } from './lesson-drafting.js';
import { Publisher, type NewAttachment } from './ports.js';
import { TaskScheduler } from './task-scheduler.js';
import { ProjectSetup } from './project-setup.js';
import { TicketCards } from './ticket-cards.js';

/** What approving a card makes beside the card's own change: the cards and the project settings it proposed. */
export interface Approval {
  readonly published: { pullRequestUrl?: string };
  readonly made: Change[];
  readonly settings: ProjectChange[];
}

/** Where a card's work goes when the user decides: published for review, or kept at a checkpoint with its note. */
@Injectable()
export class WorkKeeping {
  constructor(
    private readonly publisher: Publisher,
    private readonly attachments: Attachments,
    private readonly tickets: TicketCards,
    private readonly setup: ProjectSetup,
  ) {}

  /**
   * Publishes the card's work and makes the cards its last task proposed and the project settings it proposed, none
   * yet saved. Their templates, toolchains and agents are read first, so one that cannot be used refuses the approval
   * before anything is pushed.
   */
  async approve(card: Card, ctx: EventContext): Promise<Approval> {
    const chains = await this.tickets.chains(card);
    const settings = await this.setup.changes(card);
    const published = await this.publish(card);
    return { published, made: await this.tickets.make(card, chains, ctx), settings };
  }

  /** Saves the project settings an approval applies, once the approval itself is saved. */
  applySettings(settings: readonly ProjectChange[]): void {
    this.setup.save(settings);
  }

  /** Pushes repo work and opens or updates its draft pull request; general work has nothing to publish. */
  async publish(card: Card): Promise<{ pullRequestUrl?: string }> {
    if (card.work.kind !== 'repo') return {};
    return this.publisher.publish({
      repoPath: card.work.repoPath,
      branch: branchOf(taskToApprove(card)),
      ...pullRequestText(card),
      // Approved again after resolving conflicts: the work goes to the pull request it opened.
      ...(card.pullRequestUrl === undefined ? {} : { pullRequestUrl: card.pullRequestUrl }),
    });
  }

  /**
   * Keeps the checkpoint's work, then makes the user's decision with the note's files, which are written before the
   * change is saved.
   */
  async decide(
    card: Card,
    files: readonly NewAttachment[],
    decision: (record: CheckpointRecord) => Change,
  ): Promise<Change> {
    const record = await keepCheckpoint(this.publisher, card);
    const { change } = await this.attachments.add(decision(record), files);
    return change;
  }
}

const NO_CHANGES =
  'This card made no changes: its agents committed nothing. Send it back, or finish it without changes';

/**
 * The user approves a card in Needs review. At a checkpoint, the note says what they decided and the chain goes
 * on. With plan edits that leave a task to run, the edits apply and the chain continues. Otherwise the work is
 * published and the card is done; a repo card whose agents committed nothing is refused unless the user says so.
 */
export class ApproveCardCommand {
  constructor(
    readonly cardId: CardId,
    /** Needed at a checkpoint; not used otherwise. */
    readonly note?: string,
    /** Files the user added to the checkpoint note; every later task gets them. Only at a checkpoint. */
    readonly attachments: readonly NewAttachment[] = [],
    /** The user knows the card's agents committed nothing and finishes it anyway; without it such a card is refused. */
    readonly withoutChanges = false,
  ) {}
}

@CommandHandler(ApproveCardCommand)
export class ApproveCardHandler implements ICommandHandler<ApproveCardCommand, CardSummaryView> {
  constructor(
    private readonly cards: CardAccess,
    private readonly keeping: WorkKeeping,
    private readonly chain: ChainPolicy,
    private readonly scheduler: TaskScheduler,
  ) {}

  execute(command: ApproveCardCommand): Promise<CardSummaryView> {
    return this.cards.decide(command.cardId, () => this.approve(command));
  }

  private async approve(command: ApproveCardCommand): Promise<CardSummaryView> {
    const card = await Promise.resolve(command.cardId).then((id) => this.cards.load(id));
    if (atCheckpoint(card)) return this.pass(card, checkpointNote(command.note), command.attachments);
    if (command.attachments.length > 0) throw new DomainError('Files can go with an approval only at a checkpoint');
    const next = taskToContinueWith(card);
    if (!next) {
      if (!command.withoutChanges && (await this.chain.madeNoChanges(card))) throw new DomainError(NO_CHANGES);
      return this.publish(card);
    }
    const continuing = continueChain(card, this.scheduler.plan(card, next), this.cards.context());
    return toSummaryView(this.scheduler.restart(continuing, { kind: 'launch' }));
  }

  /** Keeps the checkpoint's work first, so a failed push leaves the card waiting at the checkpoint. */
  private async pass(card: Card, note: string, files: readonly NewAttachment[]): Promise<CardSummaryView> {
    const workspace = this.scheduler.plan(card, taskAfterCheckpoint(card));
    const passing = await this.keeping.decide(card, files, (record) =>
      passCheckpoint(card, { note, ...record }, workspace, this.cards.context()),
    );
    return toSummaryView(this.scheduler.restart(passing, { kind: 'launch' }));
  }

  /**
   * Publishes repo work first: if the push fails, the card stays in Needs review and nothing is recorded.
   * General work has nothing to publish; its folder stays as it is. The worktrees go before the card is saved as
   * Done, so no page shows Merge PR while this decision still holds the card. The cards its last task proposed are
   * saved with it. Leaving Needs review frees a place in a project that limits its working cards, so a Ready card
   * waiting for it starts now.
   */
  private async publish(card: Card): Promise<CardSummaryView> {
    const ctx = this.cards.context();
    const { published, made, settings } = await this.keeping.approve(card, ctx);
    await this.chain.removeWorktrees(card);
    const approved = approveCard(
      card,
      published,
      ctx,
      made.map((m) => m.card.id),
    );
    this.cards.saveAll([approved, ...made]);
    this.keeping.applySettings(settings);
    this.scheduler.fill();
    return toSummaryView(approved.card);
  }
}

/**
 * Pushes the branch of the checkpoint the card waits at as a record, with no pull request, when its repo is on
 * GitHub. General work has no branch, so nothing is kept but its folder.
 */
export async function keepCheckpoint(publisher: Publisher, card: Card): Promise<CheckpointRecord> {
  const task = atCheckpoint(card);
  if (card.work.kind !== 'repo' || task?.branch === undefined) return {};
  const recordBranch = task.branch;
  return { recordBranch, ...(await publisher.keep({ repoPath: card.work.repoPath, branch: recordBranch })) };
}

/** The user stops a card at its checkpoint with a note: its work is kept, the rest of the chain is cancelled. */
export class StopAtCheckpointCommand {
  constructor(
    readonly cardId: CardId,
    readonly note: string,
    /** Files the user added to the note, kept as a record of the decision. */
    readonly attachments: readonly NewAttachment[] = [],
  ) {}
}

@CommandHandler(StopAtCheckpointCommand)
export class StopAtCheckpointHandler implements ICommandHandler<StopAtCheckpointCommand, CardSummaryView> {
  constructor(
    private readonly cards: CardAccess,
    private readonly keeping: WorkKeeping,
    private readonly chain: ChainPolicy,
    private readonly scheduler: TaskScheduler,
  ) {}

  execute(command: StopAtCheckpointCommand): Promise<CardSummaryView> {
    return this.cards.decide(command.cardId, () => this.stop(command));
  }

  private async stop(command: StopAtCheckpointCommand): Promise<CardSummaryView> {
    const card = this.cards.load(command.cardId);
    const note = checkpointNote(command.note);
    if (!atCheckpoint(card)) throw new DomainError(`Card ${card.id} does not wait at a checkpoint`);
    const stopping = await this.keeping.decide(card, command.attachments, (record) =>
      stopAtCheckpoint(card, { note, ...record }, this.cards.context()),
    );
    // As with an approval: the worktrees go first, so the card is not shown Done while still being decided.
    await this.chain.removeWorktrees(card);
    const stopped = this.cards.save(stopping);
    // Leaving Needs review frees a place in a project that limits its working cards.
    this.scheduler.fill();
    return toSummaryView(stopped);
  }
}

/** The user rejects a card in Needs review, with a comment for the agent and, if asked, a lesson for it. */
export class RejectCardCommand {
  constructor(
    readonly cardId: CardId,
    readonly comment: string,
    /** Also ask for a lesson for the agent the comment goes back to. */
    readonly lesson = false,
    /** Files the user added to the comment; the task it goes back to gets them. */
    readonly attachments: readonly NewAttachment[] = [],
  ) {}
}

/** What a send-back carries besides its comment: files for the agent and, if the user asked, a lesson for it. */
@Injectable()
export class SendBackExtras {
  constructor(
    private readonly attachments: Attachments,
    private readonly drafting: LessonDrafting,
  ) {}

  /** Adds the comment's files, written before the change is saved, and the lesson request to the rejection. */
  async add(
    rejection: Change,
    command: RejectCardCommand,
    to: { target: Task; ctx: EventContext },
  ): Promise<{ change: Change; lines: string[] }> {
    const { change: attached, lines } = await this.attachments.add(rejection, command.attachments);
    if (!command.lesson) return { change: attached, lines };
    return { change: withLessonRequest(attached, to.target, command.comment, to.ctx), lines };
  }

  /** Starts drafting the lessons a saved send-back asked for. */
  draft(change: Change): void {
    for (const lesson of change.lessons ?? []) void this.drafting.draft(lesson);
  }
}

@CommandHandler(RejectCardCommand)
export class RejectCardHandler implements ICommandHandler<RejectCardCommand, CardSummaryView> {
  constructor(
    private readonly cards: CardAccess,
    private readonly scheduler: TaskScheduler,
    private readonly chain: ChainPolicy,
    private readonly extras: SendBackExtras,
  ) {}

  execute(command: RejectCardCommand): Promise<CardSummaryView> {
    return this.cards.decide(command.cardId, () => this.reject(command));
  }

  private async reject(command: RejectCardCommand): Promise<CardSummaryView> {
    const canChangeFiles = await this.chain.canChangeFiles();
    const card = this.cards.load(command.cardId);
    this.chain.requireCostRoom(card);
    const ctx = this.cards.context();
    const target = rejectionTarget(card, canChangeFiles);
    const fresh = this.chain.freshSession(card, target);
    const rejected = rejectCard(card, command.comment, ctx, canChangeFiles);
    const rejection = fresh ? inFreshSession(rejected, fresh) : rejected;
    const { change, lines } = await this.extras.add(rejection, command, { target, ctx });
    const sent = { comment: command.comment, lines, work: card.work.kind, fresh };
    const running = this.scheduler.restart(change, startAfterRejection(target, sent));
    this.extras.draft(change);
    return toSummaryView(running);
  }
}

/**
 * How a rejected task starts again: in its own session with the comment; in a fresh one in the same workspace with a
 * brief, when `fresh`; or as a new task if it was stopped before it began.
 */
function startAfterRejection(
  target: Task,
  sent: { comment: string; lines: readonly string[]; work: CardWork['kind']; fresh: FreshStart | undefined },
): HeldStart {
  const { comment, lines, fresh } = sent;
  if (neverStarted(target)) return { kind: 'launch', note: buildSendBackNote(comment, lines) };
  if (fresh) return { kind: 'fresh', brief: sendBackBrief(fresh, comment, lines) };
  return { kind: 'resume', prompt: buildRejectionPrompt(comment, sent.work, lines) };
}

/** What a fresh session is told of the task's earlier work: its last handoff note, and a comment it never got. */
function sendBackBrief(fresh: FreshStart, comment: string, attached: readonly string[]): SendBackBrief {
  const { handoffNote, earlierComment } = fresh;
  return {
    comment,
    attached: [...attached],
    handoffNote,
    ...(earlierComment === undefined || earlierComment === comment ? {} : { earlierComment }),
  };
}

/**
 * The user asks a failed task's agent to fix what it left out, such as plan edits the board could not read. It is
 * a send-back whose comment the board writes from the failure.
 */
export class AskAgentToFixCommand {
  constructor(readonly cardId: CardId) {}
}

@CommandHandler(AskAgentToFixCommand)
export class AskAgentToFixHandler implements ICommandHandler<AskAgentToFixCommand, CardSummaryView> {
  constructor(
    private readonly cards: CardAccess,
    private readonly scheduler: TaskScheduler,
    private readonly chain: ChainPolicy,
  ) {}

  execute(command: AskAgentToFixCommand): Promise<CardSummaryView> {
    return this.cards.decide(command.cardId, () => this.ask(command.cardId));
  }

  private async ask(cardId: CardId): Promise<CardSummaryView> {
    const canChangeFiles = await this.chain.canChangeFiles();
    const card = this.cards.load(cardId);
    this.chain.requireCostRoom(card);
    const { change, failure } = askAgentToFix(card, this.cards.context(), canChangeFiles);
    return toSummaryView(this.scheduler.restart(change, { kind: 'resume', prompt: buildFixPrompt(failure) }));
  }
}
