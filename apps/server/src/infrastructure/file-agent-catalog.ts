import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { AgentCatalog, UnknownAgentError, type AgentProfile } from '../application/ports.js';

/** A folder name that can be an agent. */
export const AGENT_NAME = /^[a-z][a-z0-9-]*$/;

/**
 * Reads agents from `agents/<name>/role.md` and `agents/<name>/agent.json`. Never writes them.
 * agent.json holds `tools` (a list), `maxTurns` and `timeLimitMinutes` (positive numbers) and, optionally, `model`.
 */
export class FileAgentCatalog extends AgentCatalog {
  constructor(private readonly agentsDir: string) {
    super();
  }

  async list(): Promise<AgentProfile[]> {
    const entries = await readdir(this.agentsDir, { withFileTypes: true });
    const names = entries.filter((e) => e.isDirectory() && AGENT_NAME.test(e.name)).map((e) => e.name);
    return Promise.all(names.sort().map((name) => this.profile(name)));
  }

  async profile(agent: string): Promise<AgentProfile> {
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

function readSettings(config: unknown, agent: string): Omit<AgentProfile, 'name' | 'role'> {
  const fields = (typeof config === 'object' && config !== null ? config : {}) as Record<string, unknown>;
  const problem = (what: string) => new Error(`agents/${agent}/agent.json needs ${what}`);
  const { tools, model, maxTurns, timeLimitMinutes } = fields;
  if (!Array.isArray(tools) || !tools.every((t) => typeof t === 'string'))
    throw problem('"tools": a list of tool names');
  if (!isPositive(maxTurns)) throw problem('"maxTurns": a positive number');
  if (!isPositive(timeLimitMinutes)) throw problem('"timeLimitMinutes": a positive number');
  if (model !== undefined && typeof model !== 'string') throw problem('"model" to be text, when given');
  return { tools, maxTurns, timeLimitMinutes, ...(model === undefined ? {} : { model }) };
}

function isPositive(value: unknown): value is number {
  return typeof value === 'number' && value > 0;
}
