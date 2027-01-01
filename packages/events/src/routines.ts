/** Routines and the briefings they make. Types only. */

import type { EventId, IsoTimestamp } from './base.js';

export type BriefingId = string;

/** An account outside the board a routine reads. */
export type BriefingSource = 'github' | 'jira';

/** Failed: nothing could be read or the run broke. Partial: something is missing, and `problems` says what. */
export type BriefingStatus = 'complete' | 'partial' | 'failed';

/** What happened to an item since the routine's last briefing that did not fail. */
export type BriefingChange =
  | { kind: 'new' }
  /** Calendar days since a briefing first told of it; 0 when that was earlier the same day. */
  | { kind: 'still_open'; days: number }
  | { kind: 'resolved' };

/** One thing a briefing tells the user about. */
export interface BriefingItem {
  /** What the item is, the same in every briefing: a Jira issue's key, or a pull request's or GitHub issue's URL. */
  key: string;
  title: string;
  link: string;
  /** Why it is in its group, in a line. */
  note?: string;
  /** When a briefing first told of it as waiting, or as all clear. */
  since?: IsoTimestamp;
  /** Its tag; absent for an item that was all clear last time too, and in briefings made before items were tagged. */
  change?: BriefingChange;
}

/** Something the user could do, with numbered steps when it needs them. The board never does it. */
export interface BriefingAction {
  text: string;
  /** The item it is about, when it is about one. */
  key?: string;
  steps: string[];
}

/** Something that went wrong or is not set up, in plain words, with the steps to fix it. */
export interface BriefingProblem {
  source?: BriefingSource;
  what: string;
  steps: string[];
}

/** What a routine gives back each time it fires. */
export interface Briefing {
  id: BriefingId;
  /** The routine's name: its file's, without `.json`. */
  routine: string;
  /** The routine's title when it fired. */
  title: string;
  /** The instructions it was made from; the next briefing compares with this one only while they are the same. */
  instructions?: string;
  status: BriefingStatus;
  /** When the routine was due; absent for Run now. */
  dueAt?: IsoTimestamp;
  startedAt: IsoTimestamp;
  madeAt: IsoTimestamp;
  /** The whole briefing in a line, after its counts of what changed; for a failed one, what went wrong. */
  summary: string;
  needsYou: BriefingItem[];
  fyi: BriefingItem[];
  allClear: BriefingItem[];
  /** Items that were waiting and could not be looked at, as their source was not fully read; absent when none. */
  notChecked?: BriefingItem[];
  actions: BriefingAction[];
  /** Sources that are not set up, so were not read. They do not make the briefing Partial. */
  notConnected: BriefingProblem[];
  /** What failed, and anything of the agent's answer that had to be left out. */
  problems: BriefingProblem[];
  /** What its session cost, in US dollars; absent when the session was cut off before it said. */
  costUsd?: number;
  /** When the user read it; absent while it is Unread. */
  readAt?: IsoTimestamp;
}

interface RoutineEventBase<TType extends string, TActor extends 'user' | 'server'> {
  id: EventId;
  type: TType;
  at: IsoTimestamp;
  routine: string;
  actor: { kind: TActor };
}

/** A briefing began being made: its time came (the server), or the user pressed Run now. */
export interface RoutineStarted extends RoutineEventBase<'routine.started', 'user' | 'server'> {
  briefingId: BriefingId;
  dueAt?: IsoTimestamp;
}

/** The routine's time came while its previous briefing was still being made, so no briefing is made for it. */
export interface RoutineSkipped extends RoutineEventBase<'routine.skipped', 'server'> {
  dueAt: IsoTimestamp;
}

/** The briefing is made, whole and with its cost, whatever its status. */
export interface BriefingMade extends RoutineEventBase<'briefing.made', 'server'> {
  briefing: Briefing;
}

/** The user read the briefing, by opening it or with Mark all read. */
export interface BriefingRead extends RoutineEventBase<'briefing.read', 'user'> {
  briefingId: BriefingId;
}

/** What a routine's file sets. */
export interface RoutineSettings {
  title: string;
  /** Five-field cron time, in the server's time zone. */
  cron: string;
  instructions: string;
  model: string;
  costLimitUsd: number;
}

/** The user made (`created`) or changed the routine's file on the Routines page. */
export interface RoutineSaved extends RoutineEventBase<'routine.saved', 'user'>, RoutineSettings {
  created: boolean;
}

/** The user deleted the routine's file. Its briefings stay. */
export type RoutineDeleted = RoutineEventBase<'routine.deleted', 'user'>;

/** A trial briefing was made from a draft, whole and with its cost. It is kept here only, never in the routine's list. */
export interface RoutineTrialMade extends RoutineEventBase<'routine.trial_made', 'server'> {
  briefing: Briefing;
}

export type RoutineEvent =
  RoutineStarted | RoutineSkipped | BriefingMade | BriefingRead | RoutineSaved | RoutineDeleted | RoutineTrialMade;

/** A trial briefing asked for from a draft; `briefing` is there once it is made. */
export interface RoutineTrialView {
  id: BriefingId;
  briefing?: Briefing;
}

/** One message between the user and the routine writer. */
export interface RoutineWriterMessage {
  from: 'user' | 'writer';
  text: string;
}

/** A routine not saved yet: what its file would set, and its name. */
export interface RoutineDraft extends RoutineSettings {
  name: string;
}

/** The routine writer's next message, with the draft when it wrote or changed one. */
export interface RoutineWriterReply {
  text: string;
  draft?: RoutineDraft;
  costUsd: number;
}

/** A briefing in a routine's list. */
export interface BriefingSummaryView extends Pick<
  Briefing,
  'id' | 'status' | 'dueAt' | 'madeAt' | 'summary' | 'costUsd' | 'readAt'
> {
  /** How many items need the user. */
  needsYou: number;
}

/** One routine, as its file has it, with its briefings. */
export interface RoutineView {
  name: string;
  /** Why the file cannot be used, or that it is gone; such a routine makes nothing. */
  problem?: string;
  /** What the file sets; absent when it cannot be read. */
  settings?: RoutineSettings;
  /** Its file is gone; it stays listed for its briefings. */
  gone?: true;
  nextRun?: IsoTimestamp;
  /** Since when a briefing is being made, if one is. */
  makingSince?: IsoTimestamp;
  /** What its briefings made this calendar month cost, in US dollars, in the server's time zone. */
  monthSpendUsd: number;
  /** Newest first. */
  briefings: BriefingSummaryView[];
}
