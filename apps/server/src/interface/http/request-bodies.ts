import { BadRequestException } from '@nestjs/common';
import type {
  ChainStep,
  DefaultLimitValues,
  EditedChainStep,
  ProjectFields,
  ProjectIssueSettings,
  ProjectReview,
  BacklogCardKind,
  ReviewStep,
  ScheduleFields,
  Strictness,
  TriggerFields,
} from '@agent-board/events';
import type { NewAgentInput, SkillFile } from '../../domain/new-agent.js';
import type { NewTemplateInput } from '../../domain/new-template.js';

export interface CreateCardBody {
  readonly title: string;
  readonly goal: string;
  readonly repoPath?: string;
  /** The project the card belongs to; repo work then takes its folder. */
  readonly projectId?: string;
  /** "general" for general work, which has no repo; repo work otherwise. */
  readonly work?: 'repo' | 'general';
  readonly agent?: string;
  readonly template?: string;
  /** A chain composed for this card alone. */
  readonly tasks?: ChainStep[];
  /** Merge the card's pull request by itself once GitHub can and every check passed. */
  readonly autoMerge?: boolean;
}

/**
 * Checks the body of `POST /cards`: a title and a goal, and optionally repo or general work, the repo to work on
 * and one of a chain template, a single agent, or `tasks`, a chain composed for this card alone.
 */
export function parseCreateCardBody(body: unknown): CreateCardBody {
  const value = asObject(body);
  const pick = {
    ...optionalText(value, 'agent'),
    ...optionalText(value, 'template'),
    ...(value['tasks'] === undefined ? {} : { tasks: chainTasks(value['tasks']) }),
  };
  if (Object.keys(pick).length > 1) {
    throw new BadRequestException('Pick a template, an agent or a chain of tasks, only one');
  }
  const work = workOf(value);
  const repo = optionalText(value, 'repoPath');
  if (work === 'general' && repo.repoPath !== undefined) throw new BadRequestException('General work has no repo');
  const project = optionalText(value, 'projectId');
  if (project.projectId !== undefined && repo.repoPath !== undefined) {
    throw new BadRequestException('Pick a project or a repoPath, not both');
  }
  return {
    title: requiredText(value, 'title'),
    goal: requiredText(value, 'goal'),
    ...(work === undefined ? {} : { work }),
    ...repo,
    ...project,
    ...pick,
    ...optionalFlag(value, 'autoMerge'),
  };
}

/** A field that is true or false when given. */
function optionalFlag<K extends string>(value: Record<string, unknown>, key: K): Partial<Record<K, boolean>> {
  const flag = value[key];
  if (flag === undefined) return {};
  if (typeof flag !== 'boolean') throw new BadRequestException(`${key} must be true or false`);
  return { [key]: flag } as Partial<Record<K, boolean>>;
}

/** Checks the body of `POST /templates`: its name, the line saying what it is for, and its chain. */
export function parseNewTemplateBody(body: unknown): NewTemplateInput {
  const value = asObject(body);
  return {
    name: requiredText(value, 'name'),
    summary: requiredText(value, 'summary'),
    tasks: chainTasks(value['tasks']),
  };
}

/** A chain as `[{ agent, title, checkpoint? }]`, `checkpoint` being "fresh" or "continue"; the domain checks the rest. */
function chainTasks(tasks: unknown): ChainStep[] {
  if (!Array.isArray(tasks)) throw new BadRequestException('tasks must be a list of { agent, title }');
  return tasks.map((item: unknown) => {
    const { agent, title, checkpoint } = asObject(item);
    if (typeof agent !== 'string' || typeof title !== 'string') {
      throw new BadRequestException('Each task needs an agent and a title');
    }
    if (checkpoint !== undefined && checkpoint !== 'fresh' && checkpoint !== 'continue') {
      throw new BadRequestException('checkpoint must be "fresh" or "continue"');
    }
    return { agent, title, ...(checkpoint === undefined ? {} : { checkpoint }) };
  });
}

/**
 * Checks the body of `PUT /cards/:id`: the card's title and goal, neither empty, and optionally `tasks`, its whole
 * chain as `[{ taskId?, agent, title, checkpoint? }]`, a task without `taskId` being a new one.
 */
export function parseEditCardBody(body: unknown): { title: string; goal: string; tasks?: EditedChainStep[] } {
  const value = asObject(body);
  const tasks = value['tasks'];
  return {
    title: requiredText(value, 'title'),
    goal: requiredText(value, 'goal'),
    ...(tasks === undefined ? {} : { tasks: editedChainTasks(tasks) }),
  };
}

/** A card's chain as the Edit form sends it: each step as in `chainTasks`, with the id of the task it keeps. */
function editedChainTasks(tasks: unknown): EditedChainStep[] {
  const steps = chainTasks(tasks);
  return (tasks as unknown[]).map((item, i) => {
    const { taskId } = asObject(item);
    if (taskId !== undefined && typeof taskId !== 'string') throw new BadRequestException('taskId must be text');
    return { ...steps[i], ...(taskId === undefined ? {} : { taskId }) } as EditedChainStep;
  });
}

function workOf(value: Record<string, unknown>): 'repo' | 'general' | undefined {
  const work = value['work'];
  if (work === undefined || work === 'repo' || work === 'general') return work;
  throw new BadRequestException('work must be "repo" or "general"');
}

/** Checks the body of `POST /projects` and `PUT /projects/:id`: a name, a folder and a description that may be empty. */
export function parseProjectBody(body: unknown): ProjectFields {
  const value = asObject(body);
  const description = value['description'] ?? '';
  if (typeof description !== 'string') throw new BadRequestException('description must be text');
  return { name: requiredText(value, 'name'), description: description.trim(), folder: requiredText(value, 'folder') };
}

/**
 * Checks the body of `DELETE /projects/:id/branches`: the branch names, and `confirm` true to let branches that
 * need checking first go too.
 */
export function parseDeleteBranchesBody(body: unknown): { names: string[]; confirm: boolean } {
  const value = asObject(body);
  const names = value['branches'];
  if (!Array.isArray(names) || names.some((n) => typeof n !== 'string')) {
    throw new BadRequestException('branches must be a list of branch names');
  }
  const confirm = value['confirm'] ?? false;
  if (typeof confirm !== 'boolean') throw new BadRequestException('confirm must be true or false');
  return { names: names as string[], confirm };
}

/**
 * Checks the body of `PUT /projects/:id/issues`: whether the sync is on, the chain issue cards take, and `jira`, the
 * Jira project `{ site, key }` to follow instead of GitHub Issues, or absent or null to follow GitHub.
 */
export function parseProjectIssuesBody(body: unknown): ProjectIssueSettings {
  const value = asObject(body);
  if (typeof value['on'] !== 'boolean') throw new BadRequestException('on must be true or false');
  const settings = { on: value['on'], chain: requiredText(value, 'chain') };
  const jira = value['jira'];
  if (jira === undefined || jira === null) return settings;
  const fields = asObject(jira);
  return { ...settings, jira: { site: requiredText(fields, 'site'), key: requiredText(fields, 'key') } };
}

/** The files the Projects page ticked in one of its pickers, such as `{ services: ["mysql"] }`. */
export function parseNamesBody(body: unknown, key: 'toolServers' | 'toolchains' | 'services'): string[] {
  const names = asObject(body)[key];
  if (!Array.isArray(names) || names.some((n) => typeof n !== 'string')) {
    throw new BadRequestException(`${key} must be a list of names`);
  }
  return names as string[];
}

/** The toolchains the Projects page turned on, and the build folder choice: `{ toolchains: string[], buildPerTask }`. */
export function parseProjectToolchainsBody(body: unknown): { toolchains: string[]; buildPerTask: boolean } {
  const toolchains = parseNamesBody(body, 'toolchains');
  const { buildPerTask } = asObject(body);
  if (typeof buildPerTask !== 'boolean') throw new BadRequestException('buildPerTask must be true or false');
  return { toolchains, buildPerTask };
}

/** The review steps the Projects page set: `{ steps: [{ agent, strictness? }], strictness }`; the domain checks the names. */
export function parseProjectReviewBody(body: unknown): ProjectReview {
  const { steps, strictness } = asObject(body);
  if (!Array.isArray(steps)) throw new BadRequestException('steps must be a list of { agent, strictness? }');
  if (typeof strictness !== 'string') throw new BadRequestException('strictness must be light, normal or strict');
  return { steps: steps.map(reviewStepOf), strictness: strictness as Strictness };
}

function reviewStepOf(step: unknown): ReviewStep {
  const { agent, strictness } = asObject(step);
  if (typeof agent !== 'string') throw new BadRequestException('Each step needs an agent');
  if (strictness === undefined) return { agent };
  if (typeof strictness !== 'string')
    throw new BadRequestException('A step’s strictness must be light, normal or strict');
  return { agent, strictness: strictness as Strictness };
}

/** Checks the body of `PUT /projects/:id/ready-at-once`: `{ readyAtOnce }`, kinds of card; the domain checks each one. */
export function parseProjectReadyAtOnceBody(body: unknown): BacklogCardKind[] {
  const { readyAtOnce } = asObject(body);
  if (!Array.isArray(readyAtOnce) || readyAtOnce.some((k) => typeof k !== 'string')) {
    throw new BadRequestException('readyAtOnce must be a list of kinds of card');
  }
  return readyAtOnce as BacklogCardKind[];
}

/** Checks the body of `PUT /projects/:id/color`: `{ color }`, a colour such as "#db2777", or null for the worked-out one. */
export function parseProjectColorBody(body: unknown): string | undefined {
  const { color } = asObject(body);
  if (color === null) return undefined;
  if (typeof color !== 'string') throw new BadRequestException('color must be a colour such as #db2777, or null');
  return color;
}

/** Checks the body of `PUT /projects/:id/limit`: `{ limit }`, a number of cards, or null for no limit. */
export function parseProjectLimitBody(body: unknown): number | undefined {
  const { limit } = asObject(body);
  if (limit === null) return undefined;
  if (typeof limit !== 'number') throw new BadRequestException('limit must be a number of cards, or null');
  return limit;
}

/**
 * Checks the body of `PUT /projects/:id/check`: `{ check: { command, timeoutMinutes? } }`, or `{ check: null }` for
 * none. The domain trims the command and checks the time limit.
 */
export function parseProjectCheckBody(body: unknown): { command: string; timeoutMinutes?: number } | undefined {
  const { check } = asObject(body);
  if (check === null) return undefined;
  if (typeof check !== 'object') throw new BadRequestException('check must be an object, or null');
  const { command, timeoutMinutes } = check as Record<string, unknown>;
  if (typeof command !== 'string') throw new BadRequestException('check.command must be text');
  if (timeoutMinutes !== undefined && typeof timeoutMinutes !== 'number') {
    throw new BadRequestException('check.timeoutMinutes must be a number of minutes');
  }
  return timeoutMinutes === undefined ? { command } : { command, timeoutMinutes };
}

/** Checks the body of `POST /cards/:id/reject`: the comment for the agent, and whether to ask for a lesson. */
/** A webhook's card as the Schedules page sends it; the domain trims it and checks what a card needs. */
export function parseTriggerBody(body: unknown): TriggerFields {
  const value = asObject(body);
  return {
    title: requiredText(value, 'title'),
    goal: requiredText(value, 'goal'),
    work: workOf(value) ?? 'repo',
    ...optionalText(value, 'project'),
    ...optionalText(value, 'template'),
    ...optionalText(value, 'agent'),
  };
}

/** A schedule as the Schedules page sends it: a webhook's card and a cron time. */
export function parseScheduleBody(body: unknown): ScheduleFields {
  return { cron: requiredText(asObject(body), 'cron'), ...parseTriggerBody(body) };
}

/** The name a new schedule or webhook takes, which is also its file's. */
export function parseTriggerName(body: unknown): string {
  return requiredText(asObject(body), 'name');
}

export function parseRejectCardBody(body: unknown): { comment: string; lesson: boolean } {
  const value = asObject(body);
  const lesson = value['lesson'] ?? false;
  if (typeof lesson !== 'boolean') throw new BadRequestException('lesson must be true or false');
  return { comment: requiredText(value, 'comment'), lesson };
}

/** Checks the body of `POST /cards/:id/approve` and `/stop`: the note said at a checkpoint, if any. */
export function parseNoteBody(body: unknown): string | undefined {
  return optionalText(asObject(body), 'note').note;
}

/** Checks the body of `POST /cards/:id/approve`: whether the user finishes a card that made no changes. */
export function parseWithoutChanges(body: unknown): boolean {
  return optionalFlag(asObject(body), 'withoutChanges').withoutChanges === true;
}

/** Checks the body of `POST /cards/:id/answers`: one non-empty answer for each question, in order. */
export function parseAnswersBody(body: unknown): string[] {
  const answers = asObject(body)['answers'];
  if (!Array.isArray(answers) || answers.length === 0 || answers.some((a) => typeof a !== 'string')) {
    throw new BadRequestException('answers must be a list of text, one for each question');
  }
  return answers as string[];
}

/** Checks the body of `POST /cards/:id/cost-limit`: the card's new limit in US dollars, a number above zero. */
export function parseCostLimitBody(body: unknown): number {
  const limit = asObject(body)['limitUsd'];
  if (typeof limit !== 'number' || !Number.isFinite(limit) || limit <= 0) {
    throw new BadRequestException('limitUsd must be a number of dollars above zero');
  }
  return limit;
}

/**
 * Checks the body of `POST /agents`: the agent's name, role, tools, limits and optional model, and the skill it is
 * made from, `{ name, files }` with each file `{ path, data }` and `data` its contents in base64. The domain checks
 * what an agent needs.
 */
export function parseNewAgentBody(body: unknown): NewAgentInput {
  const value = asObject(body);
  const tools = value['tools'];
  if (!Array.isArray(tools) || tools.some((tool) => typeof tool !== 'string')) {
    throw new BadRequestException('tools must be a list of tool names');
  }
  const skill = asObject(value['skill']);
  return {
    name: requiredText(value, 'name'),
    role: requiredText(value, 'role'),
    tools: tools as string[],
    maxTurns: requiredNumber(value, 'maxTurns'),
    timeLimitMinutes: requiredNumber(value, 'timeLimitMinutes'),
    ...optionalText(value, 'model'),
    skill: { name: requiredText(skill, 'name'), files: skillFiles(skill['files']) },
  };
}

function skillFiles(files: unknown): SkillFile[] {
  if (!Array.isArray(files)) throw new BadRequestException('skill.files must be a list of files');
  return files.map((item: unknown) => {
    const { path, data } = asObject(item);
    if (typeof path !== 'string' || typeof data !== 'string') {
      throw new BadRequestException('Each skill file needs a path and its contents in base64');
    }
    return { path, bytes: Buffer.from(data, 'base64') };
  });
}

function requiredNumber(value: Record<string, unknown>, key: string): number {
  const number = value[key];
  if (typeof number !== 'number') throw new BadRequestException(`${key} must be a number`);
  return number;
}

const LIMIT_KEYS = ['maxTurns', 'timeLimitMinutes', 'taskCostUsd', 'cardCostUsd'] as const;

/**
 * Checks the body of `PUT /limits` and `PUT /limits/agents/:name`: each limit to set as a number, and a limit left
 * out or null to follow the next scope. The rules for each number are the domain's.
 */
export function parseLimitsBody(body: unknown): DefaultLimitValues {
  const values: DefaultLimitValues = {};
  for (const [key, value] of Object.entries(asObject(body))) {
    const known = LIMIT_KEYS.find((k) => k === key);
    if (known === undefined) throw new BadRequestException(`${key} is not a limit`);
    if (value === null) continue;
    if (typeof value !== 'number') throw new BadRequestException(`${key} must be a number, or null to clear it`);
    values[known] = value;
  }
  return values;
}

function asObject(body: unknown): Record<string, unknown> {
  return (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
}

/** The field when it is non-empty text; nothing when it is missing or empty. */
function optionalText<K extends string>(value: Record<string, unknown>, key: K): Partial<Record<K, string>> {
  const text = value[key];
  if (text === undefined || text === '') return {};
  if (typeof text !== 'string') throw new BadRequestException(`${key} must be text`);
  return { [key]: text } as Record<K, string>;
}

function requiredText(value: Record<string, unknown>, key: string): string {
  const text = value[key];
  if (typeof text !== 'string' || text.trim() === '') throw new BadRequestException(`${key} is required`);
  return text.trim();
}

/** A query parameter that must be a non-empty string. */
/** Checks the body of `PUT /auto`: `{ "on": true }` or `{ "on": false }`. */
export function parseAutoSettingBody(body: unknown): boolean {
  const on = asObject(body)['on'];
  if (typeof on !== 'boolean') throw new BadRequestException('on must be true or false');
  return on;
}

/** Checks the body of `PUT /cards/:id/auto`: the card's own switch, or `null` to follow Settings. */
export function parseCardAutoBody(body: unknown): boolean | null {
  const auto = asObject(body)['auto'];
  if (typeof auto !== 'boolean' && auto !== null) throw new BadRequestException('auto must be true, false or null');
  return auto;
}

export function requiredQuery(value: unknown, name: string): string {
  if (typeof value !== 'string' || value === '') throw new BadRequestException(`${name} is required`);
  return value;
}
