import type { AgentCreated } from '@agent-board/events';
import { DomainError, USER, type EventContext } from './card.js';

/** A folder name that can be an agent, or a skill inside one. */
export const AGENT_NAME = /^[a-z][a-z0-9-]*$/;

/** The file every skill folder has at its top. */
export const SKILL_FILE = 'SKILL.md';

/** How much of a skill the board copies: enough for scripts and references, not a whole repo. */
export const SKILL_LIMITS = { files: 200, bytes: 10 * 1024 * 1024 } as const;

/** One file of a skill folder, by its path inside the folder. */
export interface SkillFile {
  readonly path: string;
  readonly bytes: Uint8Array;
}

/** An agent made from a skill, as the user confirmed it in the dialog. */
export interface NewAgentInput {
  readonly name: string;
  readonly role: string;
  readonly tools: readonly string[];
  readonly maxTurns: number;
  readonly timeLimitMinutes: number;
  readonly model?: string;
  readonly skill: { readonly name: string; readonly files: readonly SkillFile[] };
}

/** What `agents/<name>/agent.json` holds for an agent made from a skill. */
interface NewAgentSettings {
  readonly tools: string[];
  readonly maxTurns: number;
  readonly timeLimitMinutes: number;
  readonly model?: string;
  readonly skills: string[];
}

/** A checked new agent: the folder's name, its role.md and agent.json, and the skill to copy under `skills/`. */
export interface NewAgent {
  readonly name: string;
  readonly role: string;
  readonly settings: NewAgentSettings;
  readonly skill: { readonly name: string; readonly files: readonly SkillFile[] };
}

/**
 * Checks a new agent the way the agent loader would read it: a free folder name, a role, a list of tools, positive
 * limits, and a skill folder with SKILL.md at its top and only plain paths inside it.
 */
export function newAgent(input: NewAgentInput, taken: readonly string[]): NewAgent {
  const name = folderName(input.name.trim(), 'An agent');
  if (taken.includes(name)) throw new DomainError(`There is already an agent named ${name}`);
  const role = input.role.trim();
  if (role === '') throw new DomainError('An agent needs a role');
  const tools = [...new Set(input.tools.map((tool) => tool.trim()).filter((tool) => tool !== ''))];
  const model = input.model?.trim() ?? '';
  const skill = { name: folderName(input.skill.name.trim(), 'A skill'), files: skillFiles(input.skill.files) };
  return {
    name,
    role: `${role}\n`,
    settings: {
      tools,
      maxTurns: positive(input.maxTurns, 'Max turns'),
      timeLimitMinutes: positive(input.timeLimitMinutes, 'The time limit'),
      ...(model === '' ? {} : { model }),
      skills: [skill.name],
    },
    skill,
  };
}

function folderName(name: string, what: string): string {
  if (!AGENT_NAME.test(name)) {
    throw new DomainError(`${what} name needs lowercase letters, digits and dashes, starting with a letter`);
  }
  return name;
}

function positive(value: number, what: string): number {
  if (!Number.isFinite(value) || value <= 0) throw new DomainError(`${what} must be a positive number`);
  return value;
}

/** The skill's files, refused if SKILL.md is missing, a path could leave the folder, or the skill is too big. */
function skillFiles(files: readonly SkillFile[]): readonly SkillFile[] {
  if (!files.some((file) => file.path === SKILL_FILE)) {
    throw new DomainError(`A skill folder needs ${SKILL_FILE} at its top`);
  }
  if (files.length > SKILL_LIMITS.files) {
    throw new DomainError(`A skill may have at most ${String(SKILL_LIMITS.files)} files`);
  }
  const bytes = files.reduce((sum, file) => sum + file.bytes.byteLength, 0);
  if (bytes > SKILL_LIMITS.bytes) throw new DomainError('A skill may hold at most 10 MB');
  const paths = files.map((file) => file.path);
  const unsafe = paths.find((path) => !isPlainPath(path));
  if (unsafe !== undefined) throw new DomainError(`${unsafe} is not a path inside the skill folder`);
  const twice = paths.find((path, i) => paths.indexOf(path) !== i);
  if (twice !== undefined) throw new DomainError(`${twice} is in the skill twice`);
  return files;
}

/** A relative path of plain names: no `.` or `..`, no empty parts, no backslashes. */
function isPlainPath(path: string): boolean {
  return !path.includes('\\') && path.split('/').every((part) => part !== '' && part !== '.' && part !== '..');
}

/** The event for making an agent's folder from a skill. */
export function agentCreated(agent: NewAgent, ctx: EventContext): AgentCreated {
  const { tools, maxTurns, timeLimitMinutes, model } = agent.settings;
  return {
    id: ctx.nextId(),
    type: 'agent.created',
    at: ctx.at,
    name: agent.name,
    actor: USER,
    tools,
    maxTurns,
    timeLimitMinutes,
    ...(model === undefined ? {} : { model }),
    skill: agent.skill.name,
    files: agent.skill.files.map((file) => file.path),
  };
}
