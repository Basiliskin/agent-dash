/**
 * Types shared by the Agent Board server (NestJS) and the board (Next.js).
 *
 * Terms follow GLOSSARY.md; transitions follow .claude/skills/task-model/SKILL.md.
 * Types only: this module must not contain runtime code.
 */

import type { ProjectId } from './projects.js';
import type {
  AgentName,
  CheckpointRecord,
  CheckpointThen,
  Strictness,
  EventId,
  IsoTimestamp,
  IssueLink,
  LessonDraft,
  LessonId,
  LessonStatus,
  TaskId,
  AnsweredQuestion,
  Attachment,
  CardId,
  ReviewRequestReason,
} from './base.js';

export type * from './base.js';
export type * from './task-events.js';
import type { CardTransition, EventBase, ServerActor, UserActor, AgentActor } from './envelope.js';
import type { TaskEvent } from './task-events.js';
import type { PreventionEvent, PreventionLink } from './prevention.js';
import type { RulesCheckLink, RulesCheckMerge, RulesCheckOutcome } from './rules-check.js';
import type { ProposedCard, TicketLink } from './ticket-cards.js';
import type { SendBackDraftEvent } from './send-back-draft.js';
import type { AutoEvent, ByAuto } from './auto.js';

// ---------------------------------------------------------------------------
// Card events
// ---------------------------------------------------------------------------

/** A task as it is first added to a card's chain. */
export interface PlannedTask {
  taskId: TaskId;
  agent: AgentName;
  title: string;
  /** The card stops for the user's review after this task, although tasks remain. */
  checkpoint?: CheckpointThen;
  /** One of the project's review steps, which a plan edit may not cancel or split. */
  projectStep?: true;
  /** The task's own strictness, over the card's. */
  strictness?: Strictness;
}

/** Which run of a schedule made a card: the schedule's name and the time the run was due. */
export interface ScheduledRun {
  schedule: string;
  dueAt: IsoTimestamp;
}

/** Which call of a webhook made a card: the webhook's name and when it was called. */
export interface WebhookCall {
  webhook: string;
  calledAt: IsoTimestamp;
}

/**
 * A new card in Backlog, with its chain's first tasks. The server creates it when a schedule's run is due, a
 * labelled GitHub issue appears or a webhook is called.
 */
export interface CardCreated extends EventBase<'card.created', UserActor | ServerActor> {
  title: string;
  goal: string;
  /** Absolute path of the git repository the card's tasks work on; absent for general work. */
  repoPath?: string;
  /** The project the card belongs to: always for repo work, by choice for general work. */
  projectId?: ProjectId;
  /** The chain template the tasks came from; absent for one chosen agent or a chain composed for this card. */
  template?: string;
  tasks: PlannedTask[];
  /** The schedule run that created the card; absent for a card the user created. */
  scheduledRun?: ScheduledRun;
  /**
   * Why the card waits in Backlog though its project's Backlog setting starts its kind at once, such as an issue whose
   * text an account without write access wrote.
   */
  waitsInBacklog?: string;
  /** The GitHub issue the card was made from; absent for a card the user or a schedule created. */
  issue?: IssueLink;
  /** The webhook call that created the card. */
  webhookCall?: WebhookCall;
  /** Files the user added to the goal; every task gets them. */
  attachments?: Attachment[];
  /** The failed task a failure analysis made this prevention card for. */
  prevention?: PreventionLink;
  /** The merged cards a rule check card was made for. */
  rulesCheck?: RulesCheckLink;
  /** The card whose approved list made this ticket card. */
  ticket?: TicketLink;
  /** The ticket cards made with this one that must be cleared before it moves to Ready. */
  blockedBy?: CardId[];
  /** The user ticked Auto merge: the card merges its own pull request once GitHub can and every check passed. */
  autoMerge?: true;
  /** How hard its review steps hold the card, from its project when it was made; absent means Normal. */
  strictness?: Strictness;
  /** Made from a template that sets up its project: its last task may propose the project's settings. */
  setsUpProject?: true;
}

/**
 * Backlog → Ready. The user is ready for the chain to start, or a schedule's or webhook's card is, or a ticket card's
 * last blocker was cleared.
 */
export interface CardMovedToReady extends CardTransition<
  'card.moved_to_ready',
  'backlog',
  'ready',
  UserActor | ServerActor
> {
  /** The blocker whose merge or approval cleared the way, for a ticket card the server moved. */
  unblockedBy?: CardId;
  /** The server moved the card as it was made, because its project starts that kind of card at once. */
  byProject?: true;
}

/** A schedule's run was due while this card, its previous one, was not Done, so no new card was made. */
export interface CardScheduleSkipped extends EventBase<'card.schedule_skipped', ServerActor>, ScheduledRun {}

/** A webhook was called while this card, its previous one, was not Done, so no new card was made. */
export interface CardWebhookSkipped extends EventBase<'card.webhook_skipped', ServerActor>, WebhookCall {}

/** The issue behind a card in Backlog changed its title or text, so the card's title and goal follow it. */
export interface CardIssueChanged extends EventBase<'card.issue_changed', ServerActor> {
  title: string;
  goal: string;
}

/** What a `card.edited` changed. */
export type CardEditedField = 'title' | 'goal';

/**
 * The user changed a Backlog or Ready card's title or goal before it started, and may have added files to the goal.
 * Its project and earlier files stay as they are, and so does its chain, except a first task named after the card, which takes the new title. An issue card's
 * title and goal follow its issue instead.
 */
export interface CardEdited extends EventBase<'card.edited', UserActor> {
  title: string;
  goal: string;
  /** Which of the two the user changed; the event carries both as they now are. */
  changed: CardEditedField[];
  /** The first task, which had the card's old title and now has the new one. */
  renamedTaskId?: TaskId;
  /** Files the user added to the goal with this edit; every task gets them, as it does the card's first ones. */
  attachments?: Attachment[];
}

/**
 * The user changed a card's tasks that had not started, in its Edit form: added, removed, reordered them, gave one
 * another agent or title, or switched a stop after one. Started tasks stay as they were, and every waiting task runs
 * after them. Allowed before the card starts and while it runs or waits for review, never while an agent's plan edits
 * wait for the user.
 */
export interface CardChainEdited extends EventBase<'card.chain_edited', UserActor> {
  /** Every task not started yet, in the order they will run, as they now are. */
  tasks: PlannedTask[];
  /** Tasks of `tasks` this edit made; a task given another agent is a new task. */
  addedTaskIds: TaskId[];
  /** Waiting tasks this edit took out of the chain. One that ran before a send-back stays on the card, cancelled. */
  removedTaskIds: TaskId[];
}

/** The issue behind the card was closed or lost the `agent-board` label. Recorded once; the card stays where it is. */
export interface CardIssueLeft extends EventBase<'card.issue_left', ServerActor> {
  reason: 'closed' | 'unlabelled';
}

/** The server commented on the card's issue with the pull request, after the user approved the card. */
export interface CardIssueCommented extends EventBase<'card.issue_commented', ServerActor> {
  commentUrl: string;
}

/** Ready → Running. The chain's first task started. */
export interface CardStarted extends CardTransition<'card.started', 'ready', 'running', ServerActor> {
  firstTaskId: TaskId;
}

/**
 * Running → Needs review. Needs review → Needs review when the user kills a task waiting on answers: the card
 * then waits on the failed task instead.
 */
export interface CardReviewRequested extends CardTransition<
  'card.review_requested',
  'running' | 'needs_review',
  'needs_review',
  ServerActor
> {
  reason: ReviewRequestReason;
}

/**
 * Needs review → Done. The user approved the card's work.
 * On GitHub repos the server pushed the branch and opened a draft pull request.
 */
export interface CardApproved extends CardTransition<'card.approved', 'needs_review', 'done', UserActor>, ByAuto {
  /** Present when the server opened a draft pull request. */
  pullRequestUrl?: string;
  comment?: string;
  /** The ticket cards the approval made from the cards the last task proposed, in its order. */
  madeCards?: CardId[];
}

/**
 * Needs review → Running. The user approved a card that still has tasks to run: the chain continues
 * with the next task, after applying the plan edits the last task proposed, if any.
 */
export interface CardChainContinued
  extends CardTransition<'card.chain_continued', 'needs_review', 'running', UserActor>, ByAuto {
  /** The proposal events whose edits were applied. */
  appliedPlanEditEventIds: EventId[];
  nextTaskId: TaskId;
}

/**
 * Needs review → Running. The user approved at a checkpoint with a note saying what they decided; any proposed
 * plan edits apply, the checkpoint's branch is kept as a record, and the next task starts.
 */
export interface CardCheckpointPassed
  extends CardTransition<'card.checkpoint_passed', 'needs_review', 'running', UserActor>, CheckpointRecord {
  taskId: TaskId;
  note: string;
  appliedPlanEditEventIds: EventId[];
  nextTaskId: TaskId;
  /** Files the user added to the note; every later task of the chain gets them with it. */
  attachments?: Attachment[];
}

/**
 * Needs review → Done. The user stopped the card at a checkpoint with a note: the checkpoint's branch is kept as a
 * record and the remaining tasks are cancelled.
 */
export interface CardStoppedAtCheckpoint
  extends CardTransition<'card.stopped_at_checkpoint', 'needs_review', 'done', UserActor>, CheckpointRecord {
  taskId: TaskId;
  note: string;
  /** Files the user added to the note, kept as a record: no task is left to read them. */
  attachments?: Attachment[];
}

/**
 * Needs review → Done. The user discarded a card whose task failed: the failed task stays failed, every task not
 * started is cancelled, and nothing is pushed. The card's branches are kept.
 */
export interface CardDiscarded extends CardTransition<'card.discarded', 'needs_review', 'done', UserActor> {
  /** The failed task the card waited on. */
  taskId: TaskId;
}

/**
 * Needs review → Running. The user rejected; the comment goes to one task's agent as input:
 * the task that proposed plan edits or failed, or else the last task that can change files.
 */
export interface CardRejected extends CardTransition<'card.rejected', 'needs_review', 'running', UserActor>, ByAuto {
  comment: string;
  /** The task whose agent receives the comment. */
  returnedToTaskId: TaskId;
  /** Files the user added to the comment; that task gets them. */
  attachments?: Attachment[];
}

/** Needs review → Running. The user answered a question round; the asking task continues with the answers. */
export interface CardQuestionsAnswered
  extends CardTransition<'card.questions_answered', 'needs_review', 'running', UserActor>, ByAuto {
  taskId: TaskId;
  agent: AgentName;
  answers: AnsweredQuestion[];
  /** Files the user added to the answers; the asking task gets them. */
  attachments?: Attachment[];
}

/**
 * A card made before projects existed joined the project for its repo. The server does this once, at the start
 * after projects arrived.
 */
export interface CardProjectAssigned extends EventBase<'card.project_assigned', ServerActor> {
  projectId: ProjectId;
}

/**
 * The user let this card spend more than it may now: its own limit replaces the server's default. Allowed until the
 * card is Done, and only upwards.
 */
export interface CardCostLimitRaised extends EventBase<'card.cost_limit_raised', UserActor> {
  /** The limit before, in US dollars: the card's own, or the server's default. */
  fromUsd: number;
  toUsd: number;
}

/**
 * The user merged a Done card's pull request from the board: the server marked the draft ready, squash-merged it into
 * the default branch and deleted its branch. GitHub refusing (failing checks, conflicts) records nothing.
 */
export interface CardPullRequestMerged extends EventBase<'card.pull_request_merged', UserActor>, ByAuto {
  pullRequestUrl: string;
  /** The rule check card the merge went to, or why it went to none. */
  rulesCheck?: RulesCheckOutcome;
}

/**
 * A pull request was merged from the Board while this rule check card waited in Backlog, so the card now lists that
 * merged card too, and its goal says so.
 */
export interface CardRulesCheckExtended extends EventBase<'card.rules_check_extended', ServerActor> {
  merged: RulesCheckMerge;
  goal: string;
}

/**
 * The user updated a Done card's pull request from its base branch, and git merged it in cleanly: the server
 * committed the merge on the pull request's branch and pushed it.
 */
export interface CardBranchUpdated extends EventBase<'card.branch_updated', UserActor>, ByAuto {
  pullRequestUrl: string;
  /** The branch merged in, such as "main". */
  base: string;
}

/**
 * Done → Running. The user updated a Done card's pull request from its base branch and git could not merge it
 * cleanly: a new task, the last one, merges the base in and resolves the conflicts. Approving the card again
 * pushes its work to the same pull request.
 */
export interface CardReopenedForConflicts
  extends CardTransition<'card.reopened_for_conflicts', 'done', 'running', UserActor>, ByAuto {
  pullRequestUrl: string;
  base: string;
  /** The task added to resolve the conflicts. */
  addedTaskId: TaskId;
  agent: AgentName;
  title: string;
}

/** The user put a Done card away: it leaves the Board for the Archive page. Its pull request is left as it is. */
export interface CardArchived extends EventBase<'card.archived', UserActor> {}

/** The user brought an archived card back to the Board's Done list. */
export interface CardRestored extends EventBase<'card.restored', UserActor> {}

/**
 * The user deleted a Done or Backlog card for good: it leaves the Board and the Archive and cannot be restored. Its
 * events, attachments, folder, branches and pull request are kept.
 */
export interface CardDeleted extends EventBase<'card.deleted', UserActor> {
  /** The card was archived when it was deleted. */
  wasArchived: boolean;
  /** The card's column when it was deleted. Absent on events from before Backlog cards could be deleted: all Done. */
  fromColumn?: 'done' | 'backlog';
}

export type CardEvent =
  | CardCreated
  | CardArchived
  | CardRestored
  | CardDeleted
  | CardPullRequestMerged
  | CardRulesCheckExtended
  | CardBranchUpdated
  | CardReopenedForConflicts
  | CardProjectAssigned
  | CardCostLimitRaised
  | CardMovedToReady
  | CardScheduleSkipped
  | CardWebhookSkipped
  | CardIssueChanged
  | CardEdited
  | CardChainEdited
  | CardIssueLeft
  | CardIssueCommented
  | CardStarted
  | CardReviewRequested
  | CardApproved
  | CardChainContinued
  | CardCheckpointPassed
  | CardStoppedAtCheckpoint
  | CardDiscarded
  | CardRejected
  | CardQuestionsAnswered;

// ---------------------------------------------------------------------------
// Plan edits
// ---------------------------------------------------------------------------

/** A task to add to the chain, as an agent describes it. Its title says what the task should do. */
export interface NewTask {
  agent: AgentName;
  title: string;
}

/** A step of a new card's chain, as a template plans it. */
export interface ChainStep extends NewTask {
  checkpoint?: CheckpointThen;
  /** The task is one of the project's review steps: a plan edit may not cancel or split it. */
  projectStep?: true;
  /** The step's own strictness, over the card's. */
  strictness?: Strictness;
}

/** A task of a card's chain as the Edit form sends it: an existing task by its id, or a new one without. */
export interface EditedChainStep extends ChainStep {
  taskId?: TaskId;
}

/**
 * One plan edit. The chain runs its tasks in order, so a new task goes right after `after`, or at the
 * end without it. A new task is a checkpoint when its agent stops by default. Only pending tasks can be split, reordered or cancelled.
 */
export type PlanEdit =
  | { kind: 'add_task'; task: ChainStep; newTaskId: TaskId; after?: TaskId }
  | { kind: 'split_task'; taskId: TaskId; into: { task: ChainStep; newTaskId: TaskId }[] }
  /** `order` is the new order of all the chain's pending tasks. */
  | { kind: 'reorder'; order: TaskId[] }
  | { kind: 'cancel_task'; taskId: TaskId };

/**
 * An agent proposed a change to its own card's chain, with a reason. The card stops for review;
 * the edit applies only when the user approves (`card.chain_continued`).
 */
export interface PlanEditProposed extends EventBase<'chain.plan_edit_proposed', AgentActor> {
  edit: PlanEdit;
  reason: string;
  /**
   * The board added this edit to the agent's proposal, not the agent: a check that runs again after work the
   * agent's edits add behind the chain's checks. It applies or is dropped with the agent's edits.
   */
  byBoard?: true;
}

/** The chain's last task proposed cards; approving the card makes them. */
export interface CardsProposed extends EventBase<'chain.cards_proposed', AgentActor> {
  taskId: TaskId;
  cards: ProposedCard[];
  /** Findings, not tickets: every card made from them waits in Backlog for the user. */
  wait?: true;
}

export type ChainEvent = PlanEditProposed | CardsProposed;

// ---------------------------------------------------------------------------
// Lesson events, filed under the card the lesson came from
// ---------------------------------------------------------------------------

/** The user rejected the card and asked for a lesson for the agent the comment went back to. */
export interface LessonRequested extends EventBase<'lesson.requested', UserActor> {
  lessonId: LessonId;
  /** The task the rejection reopened; the lesson is for its agent. */
  taskId: TaskId;
  agent: AgentName;
  comment: string;
}

/** The drafting session answered: a proposed change, or no lesson beyond this card. */
export interface LessonDrafted extends EventBase<'lesson.drafted', ServerActor> {
  lessonId: LessonId;
  agent: AgentName;
  outcome: Exclude<LessonDraft['kind'], 'failed'>;
  /** The lesson, or why there is none. */
  why: string;
  costUsd: number;
}

/** The drafting session failed or its answer could not be read. */
export interface LessonDraftFailed extends EventBase<'lesson.draft_failed', ServerActor> {
  lessonId: LessonId;
  agent: AgentName;
  message: string;
}

/** The user accepted a proposed change: the agent's role.md now reads `after`. */
export interface LessonAccepted extends EventBase<'lesson.accepted', UserActor> {
  lessonId: LessonId;
  agent: AgentName;
  before: string;
  after: string;
}

/** The user set a lesson aside: discarded a proposal, or dismissed "no change" or a failed draft. */
export interface LessonDiscarded extends EventBase<'lesson.discarded', UserActor> {
  lessonId: LessonId;
  agent: AgentName;
  from: Extract<LessonStatus, 'proposed' | 'no_change' | 'draft_failed'>;
}

/** The user asked for the lesson to be drafted again, against the agent's current role.md. */
export interface LessonRedraftRequested extends EventBase<'lesson.redraft_requested', UserActor> {
  lessonId: LessonId;
  agent: AgentName;
}

export type LessonEvent =
  LessonRequested | LessonDrafted | LessonDraftFailed | LessonAccepted | LessonDiscarded | LessonRedraftRequested;

// ---------------------------------------------------------------------------
// All events
// ---------------------------------------------------------------------------

/** Every event in the log. Narrow on `type`. */
export type BoardEvent =
  CardEvent | TaskEvent | ChainEvent | LessonEvent | PreventionEvent | SendBackDraftEvent | AutoEvent;

export type BoardEventType = BoardEvent['type'];

/** Look up an event's shape by its type, e.g. `EventOfType<"task.failed">`. */
export type EventOfType<T extends BoardEventType> = Extract<BoardEvent, { type: T }>;

export type * from './projects.js';
export type * from './triggers.js';
export type * from './agent-views.js';
export type * from './agents.js';
export type * from './templates.js';
export type * from './limits.js';
export type * from './session.js';
export type * from './views.js';
export type * from './pull-requests.js';
export type * from './prevention.js';
export type * from './rules-check.js';
export type * from './ticket-cards.js';
export type * from './send-back-draft.js';
export type * from './auto.js';
export type * from './help.js';
export type * from './stats.js';
export type * from './backup.js';
export type * from './routines.js';
