/** Projects: the named repos the board's cards work on. Types only. */

import type { EventId, IsoTimestamp } from './base.js';

export type ProjectId = string;

/** The project's name, description and folder: what the user sets on the Projects page. */
export interface ProjectFields {
  name: string;
  /** Background for the agents: added to every task's prompt on the project's cards. May be empty. */
  description: string;
  /** Absolute path of the project's git repository. */
  folder: string;
}

/** Fields every project event carries. The user makes and changes projects; the server makes the first one. */
interface ProjectEventBase<TType extends string> {
  id: EventId;
  type: TType;
  at: IsoTimestamp;
  projectId: ProjectId;
  actor: { kind: 'user' } | { kind: 'server' };
}

/** A new project. The server makes the first one, from the repo it was started with. */
export interface ProjectCreated extends ProjectEventBase<'project.created'>, ProjectFields {}

/** The user changed a project. A new folder applies to new cards; cards already made keep theirs. */
export interface ProjectEdited extends ProjectEventBase<'project.edited'>, ProjectFields {}

/** The user archived a project: it leaves the new-card form and the board's filter; its cards stay. */
export type ProjectArchived = ProjectEventBase<'project.archived'>;

/** The user brought an archived project back. */
export type ProjectRestored = ProjectEventBase<'project.restored'>;

export type ProjectEvent = ProjectCreated | ProjectEdited | ProjectArchived | ProjectRestored;

/** A project as the board shows it. */
export interface ProjectView extends ProjectFields {
  id: ProjectId;
  archived: boolean;
  /** How many cards the project has, Done included. */
  cards: number;
  /** How many of them are open: not Done. */
  openCards: number;
}
