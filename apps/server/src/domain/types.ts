// Records the board keeps beside a card (types only), saved with its changes: lessons and failure analyses; and the
// shapes a new card and a proposal of cards take.
import type {
  AgentName,
  CardId,
  Strictness,
  FailureAnalysisResult,
  FailureAnalysisStatus,
  HandoffNote,
  IsoTimestamp,
  LessonDraft,
  LessonId,
  LessonStatus,
  SkippedToolServer,
  TaskFailureReason,
  TaskId,
  CardWork,
  ChainStep,
  EventId,
  PlanEdit,
  IssueLink,
  PreventionLink,
  ProjectId,
  ProposedCard,
  RulesCheckLink,
  ScheduledRun,
  TicketLink,
  WebhookCall,
} from '@agent-board/events';

/** A proposed change to one agent's instructions, drafted from a rejection comment. */
export interface Lesson {
  readonly id: LessonId;
  readonly cardId: CardId;
  /** The task the rejection reopened; the lesson is for its agent. */
  readonly taskId: TaskId;
  readonly agent: string;
  readonly comment: string;
  readonly status: LessonStatus;
  readonly requestedAt: IsoTimestamp;
  /** The reopened task's handoff note as it was when rejected; reopening clears it from the task. */
  readonly handoffNote?: HandoffNote;
  readonly draft?: LessonDraft;
}

/** A read of one failed task's session against the project's current main, for prevention cards. */
export interface FailureAnalysis {
  readonly id: string;
  /** The failed card and task. A task gets one analysis, however often it fails. */
  readonly cardId: CardId;
  readonly taskId: TaskId;
  readonly agent: AgentName;
  readonly failure: TaskFailureReason;
  readonly status: FailureAnalysisStatus;
  readonly requestedAt: IsoTimestamp;
  readonly result?: FailureAnalysisResult;
}

/** What a task's latest session was given of the tool servers its agent names. */
export interface TaskToolServers {
  readonly got: readonly string[];
  readonly skipped: readonly SkippedToolServer[];
}

/** The cards one task proposed, waiting on its card for the user's approval. */
export interface CardsProposal {
  readonly taskId: TaskId;
  readonly agent: AgentName;
  /** The `chain.cards_proposed` event that recorded them. */
  readonly eventId: EventId;
  readonly cards: readonly ProposedCard[];
  /** Findings, not tickets: every card made from them waits in Backlog for the user. */
  readonly wait?: true;
}

/** What a new card is made from: its chain, and what made it when the server rather than the user did. */
export interface NewCard {
  readonly title: string;
  readonly goal: string;
  readonly work: CardWork;
  readonly projectId?: ProjectId;
  /** The chain, in the order its tasks run. */
  readonly tasks: readonly ChainStep[];
  /** The template the tasks came from, if any. */
  readonly template?: string;
  /** The schedule run creating the card; the server, not the user, creates it then. */
  readonly scheduledRun?: ScheduledRun;
  /** The GitHub issue creating the card; the server creates it then too. */
  readonly issue?: IssueLink;
  /** The webhook call creating the card; the server creates it then too. */
  readonly webhookCall?: WebhookCall;
  /** The failed task a failure analysis is making this card for; the server creates it then too. */
  readonly prevention?: PreventionLink;
  /** The merged cards a rule check card is being made for; the server creates it then too. */
  readonly rulesCheck?: RulesCheckLink;
  /** The card whose approved list is making this ticket card; the server creates it then too. */
  readonly ticket?: TicketLink;
  /** The ticket cards made before it that block it. */
  readonly blockedBy?: readonly CardId[];
  /** The user ticked Auto merge; general work, which opens no pull request, never has it. */
  readonly autoMerge?: boolean;
  /** How hard its review steps hold it, from its project. */
  readonly strictness?: Strictness;
  /** Made from a template that sets up its project. */
  readonly setsUpProject?: true;
}

/**
 * What a send-back that starts a fresh session tells it besides its first prompt: the send-back's comment with the
 * lines naming its files, and the task's last handoff note.
 */
export interface SendBackBrief {
  readonly comment: string;
  readonly attached: readonly string[];
  /** The note the task last finished with; none if it never finished. */
  readonly handoffNote?: HandoffNote | undefined;
  /** The comment of an earlier fresh send-back whose session never ran, when it differs from `comment`. */
  readonly earlierComment?: string;
}

/**
 * How a held task starts: `launch` a new session, `note` after its first prompt; `resume` its own with `prompt`;
 * `fresh` a new session in the worktree it already has, briefed on the send-back.
 */
export type HeldStart =
  | { readonly kind: 'launch'; readonly note?: string }
  | { readonly kind: 'resume'; readonly prompt: string }
  | { readonly kind: 'fresh'; readonly brief: SendBackBrief };

/** The issue behind an issue card: whether it has left (closed or unlabelled), and the comment made on approve. */
export interface CardIssue extends IssueLink {
  readonly left?: 'closed' | 'unlabelled';
  readonly commentUrl?: string;
}

/** Which schedule made a card, for which due time, and the latest later run skipped because the card was open. */
export interface CardSchedule {
  readonly name: string;
  readonly dueAt: IsoTimestamp;
  readonly skippedAt?: IsoTimestamp;
}

/** Plan edits one task proposed. They apply, in order, only when the user approves. */
export interface Proposal {
  readonly taskId: TaskId;
  readonly agent: AgentName;
  readonly edits: readonly ProposedEdit[];
}

interface ProposedEdit {
  /** The `chain.plan_edit_proposed` event that recorded it. */
  readonly eventId: EventId;
  readonly edit: PlanEdit;
  readonly reason: string;
}
