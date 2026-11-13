import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { AgentCatalog } from '../application/ports.js';

/** What the runner needs from an agent's folder. The full profile (model, limits, skills) arrives in milestone 3. */
export interface AgentProfile {
  readonly role: string;
  readonly tools: readonly string[];
}

const AGENT_NAME = /^[a-z][a-z0-9-]*$/;

/** Reads agents from `agents/<name>/role.md` and `agents/<name>/agent.json`. Never writes them. */
export class FileAgentCatalog extends AgentCatalog {
  constructor(private readonly agentsDir: string) {
    super();
  }

  async role(agent: string): Promise<string> {
    return (await this.profile(agent)).role;
  }

  async profile(agent: string): Promise<AgentProfile> {
    if (!AGENT_NAME.test(agent)) throw new Error(`Invalid agent name: ${agent}`);
    const folder = join(this.agentsDir, agent);
    const [role, json] = await Promise.all([
      readFile(join(folder, 'role.md'), 'utf8'),
      readFile(join(folder, 'agent.json'), 'utf8'),
    ]);
    return { role, tools: readTools(JSON.parse(json) as unknown, agent) };
  }
}

function readTools(config: unknown, agent: string): string[] {
  const tools = (config as { tools?: unknown } | null)?.tools;
  if (!Array.isArray(tools) || !tools.every((t) => typeof t === 'string')) {
    throw new Error(`agents/${agent}/agent.json needs "tools": a list of tool names`);
  }
  return tools;
}
