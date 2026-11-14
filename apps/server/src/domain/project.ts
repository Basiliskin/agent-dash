import type { BoardEvent, ProjectEvent, ProjectFields, ProjectId } from '@agent-board/events';
import { DomainError, SERVER, USER, type Card, type Change, type EventContext } from './card.js';

/** A named repo the board's cards work on, with background for the agents. */
export interface Project extends ProjectFields {
  readonly id: ProjectId;
  readonly archived: boolean;
}

/** A project's new state and the event that explains it. Saved together or not at all. */
export interface ProjectChange {
  readonly project: Project;
  readonly event: ProjectEvent;
}

/** The fields as the user typed them, trimmed. A project needs a name and a folder; the description may be empty. */
export function projectFields(input: ProjectFields): ProjectFields {
  const fields = { name: input.name.trim(), description: input.description.trim(), folder: input.folder.trim() };
  if (fields.name === '') throw new DomainError('A project needs a name');
  if (fields.folder === '') throw new DomainError('A project needs a folder');
  return fields;
}

/** A new project. The user makes one on the Projects page; the server makes the first, from its own repo. */
export function createProject(input: ProjectFields, ctx: EventContext, byServer = false): ProjectChange {
  const fields = projectFields(input);
  const project: Project = { id: ctx.nextId(), ...fields, archived: false };
  return {
    project,
    event: {
      id: ctx.nextId(),
      type: 'project.created',
      at: ctx.at,
      projectId: project.id,
      actor: byServer ? SERVER : USER,
      ...fields,
    },
  };
}

/** The user changes a project's name, description or folder. Cards already made keep their folder. */
export function editProject(project: Project, input: ProjectFields, ctx: EventContext): ProjectChange {
  const fields = projectFields(input);
  return {
    project: { ...project, ...fields },
    event: { id: ctx.nextId(), type: 'project.edited', at: ctx.at, projectId: project.id, actor: USER, ...fields },
  };
}

/** The user archives a project, or brings it back. Its cards and their history stay either way. */
export function archiveProject(project: Project, archived: boolean, ctx: EventContext): ProjectChange {
  if (project.archived === archived) {
    throw new DomainError(archived ? 'The project is already archived' : 'The project is not archived');
  }
  return {
    project: { ...project, archived },
    event: {
      id: ctx.nextId(),
      type: archived ? 'project.archived' : 'project.restored',
      at: ctx.at,
      projectId: project.id,
      actor: USER,
    },
  };
}

/** A card made before projects existed joins the project for its repo. */
export function assignProject(card: Card, projectId: ProjectId, ctx: EventContext): Change {
  if (card.projectId !== undefined) throw new DomainError('The card already belongs to a project');
  const event: BoardEvent = {
    id: ctx.nextId(),
    type: 'card.project_assigned',
    at: ctx.at,
    cardId: card.id,
    actor: SERVER,
    projectId,
  };
  return { card: { ...card, projectId }, events: [event] };
}
