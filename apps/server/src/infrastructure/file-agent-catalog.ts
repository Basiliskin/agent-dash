import { access, readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { AgentFiles, UnknownAgentError, type AgentFile } from '../application/ports.js';
import { AGENT_NAME, SKILL_FILE } from '../domain/new-agent.js';

/**
 * Reads agents from `agents/<name>/role.md` and `agents/<name>/agent.json`. Never writes them.
 * agent.json holds `tools` (a list) and, optionally, `model`, `mcp` (the names of the tool servers under `tools/` its
 * sessions get), `maxTurns` and `timeLimitMinutes` (positive numbers; the default limits apply when left out), and
 * `skills`: the names of the skill folders under `agents/<name>/skills/`, each with its SKILL.md, that its sessions get,
 * `makesCards`: true when its tasks are told how to propose cards ("findings" for an audit's, which all wait in Backlog),
 * `reviews`: true when its tasks report findings, sorted at the card's review strictness, and `checkpoint`: true when the
 * card stops after its tasks by default, with `then` ("fresh", the default, or "continue") for how the next task starts.
 */
export class FileAgentCatalog extends AgentFiles {
  constructor(private readonly agentsDir: string) {
    super();
  }

  async list(): Promise<AgentFile[]> {
    const entries = await readdir(this.agentsDir, { withFileTypes: true });
    const names = entries.filter((e) => e.isDirectory() && AGENT_NAME.test(e.name)).map((e) => e.name);
    return Promise.all(names.sort().map((name) => this.file(name)));
  }

  async file(agent: string): Promise<AgentFile> {
    if (!AGENT_NAME.test(agent)) throw new UnknownAgentError(agent);
    const folder = join(this.agentsDir, agent);
    const [role, json] = await Promise.all([
      readFile(join(folder, 'role.md'), 'utf8'),
      readFile(join(folder, 'agent.json'), 'utf8'),
    ]).catch((error: unknown) => {
      throw (error as NodeJS.ErrnoException).code === 'ENOENT' ? new UnknownAgentError(agent) : error;
    });
    const { skills, ...settings } = readSettings(JSON.parse(json) as unknown, agent);
    return { name: agent, role, ...settings, ...(await this.skills(folder, skills, agent)) };
  }

  /**
   * The agent's skills and its folder, by its full path for `claude`. Refused if a listed skill has no SKILL.md, or
   * if `skills/` holds a folder not listed, since `--plugin-dir` hands sessions every skill there.
   */
  private async skills(folder: string, names: readonly string[], agent: string): Promise<Pick<AgentFile, 'skills'>> {
    if (names.length === 0) return {};
    await Promise.all(
      names.map((name) =>
        access(join(folder, 'skills', name, SKILL_FILE)).catch(() => {
          throw new Error(
            `agents/${agent}/agent.json lists the skill ${name}, but skills/${name}/${SKILL_FILE} is missing`,
          );
        }),
      ),
    );
    const folders = await readdir(join(folder, 'skills'), { withFileTypes: true });
    const unlisted = folders.find((entry) => entry.isDirectory() && !names.includes(entry.name));
    if (unlisted !== undefined) {
      throw new Error(
        `agents/${agent}/skills/${unlisted.name} is not listed in agent.json's "skills"; list it or remove it, since its sessions would get every skill there`,
      );
    }
    return { skills: { folder: resolve(folder), names } };
  }
}

function readSettings(
  config: unknown,
  agent: string,
): Omit<AgentFile, 'name' | 'role' | 'skills'> & { skills: string[] } {
  const fields = (typeof config === 'object' && config !== null ? config : {}) as Record<string, unknown>;
  const problem = (what: string) => new Error(`agents/${agent}/agent.json needs ${what}`);
  const {
    tools,
    model,
    maxTurns,
    timeLimitMinutes,
    mcp = [],
    skills = [],
    makesCards,
    checkpoint,
    then,
    reviews,
  } = fields;
  if (!isTextList(tools)) throw problem('"tools": a list of tool names');
  const limits = {
    ...optionalLimit('maxTurns', maxTurns, problem),
    ...optionalLimit('timeLimitMinutes', timeLimitMinutes, problem),
  };
  const named = isTextList(skills) && skills.every((name) => AGENT_NAME.test(name));
  if (!named) throw problem('"skills" to be a list of skill folder names, when given');
  return {
    tools,
    limits,
    skills,
    ...optionalMakesCards(makesCards, problem),
    ...optionalReviews(reviews, problem),
    ...optionalCheckpoint(checkpoint, then, problem),
    ...optionalSettings(model, mcp, problem),
  };
}

/** Whether the agent's tasks are told how to propose cards; left out, they are not. */
function optionalMakesCards(makesCards: unknown, problem: (what: string) => Error): Pick<AgentFile, 'makesCards'> {
  if (makesCards === undefined || makesCards === false) return {};
  if (makesCards !== true && makesCards !== 'findings') {
    throw problem('"makesCards" to be true, false or "findings", when given');
  }
  return { makesCards };
}

/** Whether the agent's tasks report findings, sorted at the card's review strictness; left out, they do not. */
function optionalReviews(reviews: unknown, problem: (what: string) => Error): Pick<AgentFile, 'reviews'> {
  if (reviews !== undefined && typeof reviews !== 'boolean') throw problem('"reviews" to be true or false, when given');
  return reviews === true ? { reviews } : {};
}

/** Whether the card stops after the agent's tasks by default, and how the next task starts; left out, it does not. */
function optionalCheckpoint(
  checkpoint: unknown,
  then: unknown,
  problem: (what: string) => Error,
): Pick<AgentFile, 'checkpoint'> {
  if (checkpoint !== undefined && typeof checkpoint !== 'boolean') {
    throw problem('"checkpoint" to be true or false, when given');
  }
  if (then !== undefined && (checkpoint !== true || (then !== 'fresh' && then !== 'continue'))) {
    throw problem('"then" to be "fresh" or "continue", with "checkpoint": true');
  }
  return checkpoint === true ? { checkpoint: then ?? 'fresh' } : {};
}

/** A limit the file may set; left out, the default limits apply. */
function optionalLimit(
  key: 'maxTurns' | 'timeLimitMinutes',
  value: unknown,
  problem: (what: string) => Error,
): Partial<Record<typeof key, number>> {
  if (value === undefined) return {};
  if (!isPositive(value)) throw problem(`"${key}" to be a positive number, when given`);
  return { [key]: value };
}

/** The settings an agent.json may leave out: its model, and the tool servers it gets (none by default). */
function optionalSettings(
  model: unknown,
  mcp: unknown,
  problem: (what: string) => Error,
): Pick<AgentFile, 'mcp' | 'model'> {
  if (model !== undefined && typeof model !== 'string') throw problem('"model" to be text, when given');
  if (!isTextList(mcp)) throw problem('"mcp" to be a list of tool server names, when given');
  return { mcp, ...(model === undefined ? {} : { model }) };
}

function isTextList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === 'string');
}

function isPositive(value: unknown): value is number {
  return typeof value === 'number' && value > 0;
}
