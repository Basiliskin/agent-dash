import type {
  BacklogCardKind,
  BoardEvent,
  JiraProject,
  ProjectEvent,
  ProjectFields,
  ProjectId,
  ProjectIssueSettings,
  ProjectCheck,
  ProjectReview,
} from '@agent-board/events';
import { DomainError, SERVER, USER, type Card, type Change, type EventContext } from './card.js';
import { DEFAULT_ISSUE_TEMPLATE } from './issue-cards.js';
import { checkReviewSteps, DEFAULT_STRICTNESS } from './review-steps.js';

/** A new project's issue sync: on, with the default chain. */
export const DEFAULT_ISSUE_SETTINGS: ProjectIssueSettings = { on: true, chain: DEFAULT_ISSUE_TEMPLATE };

/** A named repo the board's cards work on, with background for the agents. */
export interface Project extends ProjectFields {
  readonly id: ProjectId;
  readonly archived: boolean;
  readonly issues: ProjectIssueSettings;
  /** The per-project tool servers ticked on, by name: its cards' tasks get them when their agents name them. */
  readonly toolServers: readonly string[];
  /** The toolchains turned on, by name: its cards' agents may use those languages' tools. */
  readonly toolchains: readonly string[];
  /** Each task builds in its own folder instead of each toolchain's shared one. */
  readonly buildPerTask: boolean;
  /** The services ticked, by name: the database servers its cards' tasks use. */
  readonly services: readonly string[];
  /** The review steps and strictness its new repo cards take. */
  readonly review: ProjectReview;
  /** The kinds of new card it moves from Backlog to Ready as soon as they are made; empty leaves them all in Backlog. */
  readonly readyAtOnce: readonly BacklogCardKind[];
  /** The colour the user picked, `#rrggbb`; absent while the board works one out from the id. */
  readonly color?: string;
  /** How many of its cards may be working at once, in Running or Needs review; absent for no limit. */
  readonly limit?: number;
  /** The command the server runs outside the sandbox after each of its repo tasks that commits; absent for none. */
  readonly check?: ProjectCheck;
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
  const project: Project = {
    id: ctx.nextId(),
    ...fields,
    archived: false,
    issues: DEFAULT_ISSUE_SETTINGS,
    toolServers: [],
    toolchains: [],
    buildPerTask: false,
    services: [],
    review: { steps: [], strictness: DEFAULT_STRICTNESS },
    readyAtOnce: [],
  };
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

const JIRA_SITE = /^[a-z0-9][a-z0-9-]*\.atlassian\.net$/;
const JIRA_KEY = /^[A-Z][A-Z0-9_]+$/;

function jiraProject(input: JiraProject): JiraProject {
  const site = input.site
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '');
  const key = input.key.trim().toUpperCase();
  if (!JIRA_SITE.test(site))
    throw new DomainError('The Jira site must be a Jira Cloud one, such as acme.atlassian.net');
  if (!JIRA_KEY.test(key)) throw new DomainError('The Jira project key must be letters and digits, such as SHOP');
  return { site, key };
}

/**
 * The user turns the project's issue sync on or off, picks the chain its issue cards take, or picks a Jira project to
 * follow instead of the repo's GitHub Issues. The site is a Jira Cloud one, such as "acme.atlassian.net"; the key is
 * upper-cased.
 */
export function setProjectIssues(project: Project, input: ProjectIssueSettings, ctx: EventContext): ProjectChange {
  const jira = input.jira && jiraProject(input.jira);
  const issues: ProjectIssueSettings = { on: input.on, chain: input.chain.trim(), ...(jira ? { jira } : {}) };
  if (issues.chain === '') throw new DomainError('Issue cards need a template or an agent');
  if (JSON.stringify(issues) === JSON.stringify(project.issues)) {
    throw new DomainError('The issue settings are already so');
  }
  return {
    project: { ...project, issues },
    event: { id: ctx.nextId(), type: 'project.issues_set', at: ctx.at, projectId: project.id, actor: USER, issues },
  };
}

/**
 * The user ticks the project's per-project tool servers on or off. `perProject` names every server in `tools/` that
 * is per-project now: the server checks each tick against it, so a tick for a file that is gone, or no longer
 * per-project, is refused rather than saved.
 */
export function setProjectToolServers(
  project: Project,
  ticked: readonly string[],
  perProject: readonly string[],
  ctx: EventContext,
): ProjectChange {
  const toolServers = [...new Set(ticked)].sort();
  const unknown = toolServers.find((name) => !perProject.includes(name));
  if (unknown !== undefined) throw new DomainError(`tools/${unknown}.json is not a per-project tool server`);
  if (toolServers.join('\n') === [...project.toolServers].sort().join('\n')) {
    throw new DomainError('The tool servers are already so');
  }
  return {
    project: { ...project, toolServers },
    event: {
      id: ctx.nextId(),
      type: 'project.tool_servers_set',
      at: ctx.at,
      projectId: project.id,
      actor: USER,
      toolServers,
    },
  };
}

/**
 * The user turns the project's toolchains on or off, and picks whether each task builds in its own folder. `known`
 * names every file in `toolchains/` now: a name that is not one of them is refused rather than saved.
 */
export function setProjectToolchains(
  project: Project,
  input: { readonly toolchains: readonly string[]; readonly buildPerTask: boolean },
  known: readonly string[],
  ctx: EventContext,
): ProjectChange {
  const toolchains = [...new Set(input.toolchains)].sort();
  const unknown = toolchains.find((name) => !known.includes(name));
  if (unknown !== undefined) throw new DomainError(`There is no toolchain file toolchains/${unknown}.json`);
  const same = toolchains.join('\n') === [...project.toolchains].sort().join('\n');
  if (same && input.buildPerTask === project.buildPerTask) throw new DomainError('The toolchains are already so');
  const { buildPerTask } = input;
  return {
    project: { ...project, toolchains, buildPerTask },
    event: {
      id: ctx.nextId(),
      type: 'project.toolchains_set',
      at: ctx.at,
      projectId: project.id,
      actor: USER,
      toolchains,
      buildPerTask,
    },
  };
}

/**
 * The user ticks the project's services on or off. `known` names every file in `services/` now: a name that is not
 * one of them is refused rather than saved.
 */
export function setProjectServices(
  project: Project,
  ticked: readonly string[],
  known: readonly string[],
  ctx: EventContext,
): ProjectChange {
  const services = [...new Set(ticked)].sort();
  const unknown = services.find((name) => !known.includes(name));
  if (unknown !== undefined) throw new DomainError(`There is no service file services/${unknown}.json`);
  if (services.join() === [...project.services].sort().join()) throw new DomainError('The services are already so');
  const base = { id: ctx.nextId(), at: ctx.at, projectId: project.id, actor: USER };
  return { project: { ...project, services }, event: { ...base, type: 'project.services_set', services } };
}

/**
 * The user sets the project's review steps and strictness. `reviewers` names every agent that changes no files: only
 * those can be a step. Cards already made keep the steps they took.
 */
export function setProjectReview(
  project: Project,
  input: ProjectReview,
  reviewers: ReadonlySet<string>,
  ctx: EventContext,
): ProjectChange {
  const review = { steps: checkReviewSteps(input.steps, input.strictness, reviewers), strictness: input.strictness };
  if (JSON.stringify(review) === JSON.stringify(project.review))
    throw new DomainError('The review steps are already so');
  return {
    project: { ...project, review },
    event: { id: ctx.nextId(), type: 'project.review_set', at: ctx.at, projectId: project.id, actor: USER, review },
  };
}

/** Every kind of card that lands in Backlog, in the order the Projects page lists them. */
const BACKLOG_CARD_KINDS: readonly BacklogCardKind[] = ['own', 'issue', 'finding', 'prevention', 'rules_check'];

/**
 * The user picks which kinds of new card the project moves to Ready as soon as they are made; none turns it off. Only
 * cards made after it are moved: those already in Backlog stay.
 */
export function setProjectReadyAtOnce(
  project: Project,
  kinds: readonly BacklogCardKind[],
  ctx: EventContext,
): ProjectChange {
  const unknown = kinds.find((kind) => !BACKLOG_CARD_KINDS.includes(kind));
  if (unknown !== undefined) throw new DomainError(`There is no kind of card called ${unknown}`);
  const readyAtOnce = BACKLOG_CARD_KINDS.filter((kind) => kinds.includes(kind));
  if (readyAtOnce.join() === BACKLOG_CARD_KINDS.filter((k) => project.readyAtOnce.includes(k)).join()) {
    throw new DomainError('The Backlog setting is already so');
  }
  return {
    project: { ...project, readyAtOnce },
    event: {
      id: ctx.nextId(),
      type: 'project.ready_at_once_set',
      at: ctx.at,
      projectId: project.id,
      actor: USER,
      readyAtOnce,
    },
  };
}

const HEX_COLOR = /^#[0-9a-f]{6}$/;

/**
 * The user picks the project's colour, `#rrggbb` in any case, or `undefined` to go back to the colour the board works
 * out from the project's id.
 */
export function setProjectColor(project: Project, input: string | undefined, ctx: EventContext): ProjectChange {
  const color = input?.trim().toLowerCase();
  if (color !== undefined && !HEX_COLOR.test(color)) throw new DomainError('A colour is written #rrggbb');
  if (color === project.color) throw new DomainError('The project already has that colour');
  const rest = { ...project };
  delete rest.color;
  return {
    project: color === undefined ? rest : { ...rest, color },
    event: {
      id: ctx.nextId(),
      type: 'project.color_set',
      at: ctx.at,
      projectId: project.id,
      actor: USER,
      color: color ?? null,
    },
  };
}

/**
 * The user sets how many of the project's cards may be working at once (in Running or Needs review), a whole number
 * from 1, or `undefined` to take the limit off. Its Ready cards wait while it is full.
 */
export function setProjectLimit(project: Project, limit: number | undefined, ctx: EventContext): ProjectChange {
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) {
    throw new DomainError('A project’s limit is a whole number of cards, 1 or more');
  }
  if (limit === project.limit) {
    throw new DomainError(limit === undefined ? 'The project has no limit' : 'The project already has that limit');
  }
  const rest = { ...project };
  delete rest.limit;
  return {
    project: limit === undefined ? rest : { ...rest, limit },
    event: {
      id: ctx.nextId(),
      type: 'project.limit_set',
      at: ctx.at,
      projectId: project.id,
      actor: USER,
      limit: limit ?? null,
    },
  };
}

/**
 * The user sets the command the server runs outside the sandbox after each of the project's repo tasks that commits,
 * or `undefined` to take it off. Cards already made get it too: the check is read when a task ends.
 */
export function setProjectCheck(project: Project, check: ProjectCheck | undefined, ctx: EventContext): ProjectChange {
  const same = check?.command === project.check?.command && check?.timeoutMinutes === project.check?.timeoutMinutes;
  if (same)
    throw new DomainError(check === undefined ? 'The project has no check' : 'The project already has that check');
  const rest = { ...project };
  delete rest.check;
  return {
    project: check === undefined ? rest : { ...rest, check },
    event: {
      id: ctx.nextId(),
      type: 'project.check_set',
      at: ctx.at,
      projectId: project.id,
      actor: USER,
      check: check ?? null,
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
