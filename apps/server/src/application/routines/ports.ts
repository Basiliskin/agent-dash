// What routines need from the outside world. Infrastructure implements them.
import type { Briefing, BriefingId, BriefingMade, BriefingProblem, IsoTimestamp } from '@agent-board/events';
import type { BriefingSession } from '../../domain/briefing.js';
import type { RoutineChange, RoutineRun } from '../../domain/routine-runs.js';
import type { Routine } from '../../domain/routines.js';
import type { ToolServer } from '../tool-server-ports.js';

/** One file under `routines/`: the routine it holds, or why it cannot be used. */
export type RoutineFile =
  { readonly name: string; readonly routine: Routine } | { readonly name: string; readonly problem: string };

export abstract class RoutineCatalog {
  /** Every routine file, by name. */
  abstract list(): Promise<RoutineFile[]>;
}

/** Where routines stand, and every briefing they made. */
export abstract class RoutineStore {
  abstract runs(): RoutineRun[];
  /** Every briefing, newest first. */
  abstract briefings(): Briefing[];
  abstract briefing(id: BriefingId): Briefing | undefined;
  /** The routine's `briefing.made` events from `since` on, oldest first. */
  abstract madeSince(routine: string, since: IsoTimestamp): BriefingMade[];
  /** Writes the new state and appends its events in one transaction. */
  abstract save(change: RoutineChange): void;
}

/** Whether the board's machine is signed in to GitHub: `gh` cannot be used at all, or its login is broken. */
export type GitHubLoginState = 'connected' | { readonly state: 'not_connected' | 'failed'; readonly why: string };

export abstract class GitHubLogin {
  abstract check(): Promise<GitHubLoginState>;
}

export interface BriefingAgentInput {
  readonly briefingId: BriefingId;
  readonly prompt: string;
  readonly model: string;
  readonly costLimitUsd: number;
  /** Whether the agent gets the board's read-only `gh` tool. */
  readonly github: boolean;
  /** Atlassian's tool server, its tools already cut down to those that read. */
  readonly jira?: ToolServer;
}

export abstract class BriefingAgent {
  /** Runs the read-only session to its end. Never settles once the server is shutting down. */
  abstract run(input: BriefingAgentInput): Promise<BriefingSession>;
}

/** What a source that is not set up, or is broken, says in the briefing. */
export type SourceProblem = BriefingProblem & Required<Pick<BriefingProblem, 'source'>>;
