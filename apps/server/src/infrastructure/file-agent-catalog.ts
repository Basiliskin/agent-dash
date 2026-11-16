import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { AgentFiles, UnknownAgentError, type AgentFile } from '../application/ports.js';

/** A folder name that can be an agent. */
export const AGENT_NAME = /^[a-z][a-z0-9-]*$/;

/**
 * Reads agents from `agents/<name>/role.md` and `agents/<name>/agent.json`. Never writes them.
 * agent.json holds `tools` (a list) and, optionally, `model`, `mcp` (the names of the tool servers under `tools/` its
 * sessions get), and `maxTurns` and `timeLimitMinutes` (positive numbers; the default limits apply when left out).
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
    return { name: agent, role, ...readSettings(JSON.parse(json) as unknown, agent) };
  }
}

function readSettings(config: unknown, agent: string): Omit<AgentFile, 'name' | 'role'> {
  const fields = (typeof config === 'object' && config !== null ? config : {}) as Record<string, unknown>;
  const problem = (what: string) => new Error(`agents/${agent}/agent.json needs ${what}`);
  const { tools, model, maxTurns, timeLimitMinutes, mcp = [] } = fields;
  if (!isTextList(tools)) throw problem('"tools": a list of tool names');
  const limits = {
    ...optionalLimit('maxTurns', maxTurns, problem),
    ...optionalLimit('timeLimitMinutes', timeLimitMinutes, problem),
  };
  return { tools, limits, ...optionalSettings(model, mcp, problem) };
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
