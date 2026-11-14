import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { AgentInstructions, UnknownAgentError } from '../application/ports.js';
import { AGENT_NAME } from './file-agent-catalog.js';

/** Reads and writes `agents/<name>/role.md`. Writes go through a temporary file, so a reader never sees half a file. */
export class FileAgentInstructions extends AgentInstructions {
  constructor(private readonly agentsDir: string) {
    super();
  }

  async read(agent: string): Promise<string> {
    return readFile(this.path(agent), 'utf8').catch((error: unknown) => {
      throw (error as NodeJS.ErrnoException).code === 'ENOENT' ? new UnknownAgentError(agent) : error;
    });
  }

  async write(agent: string, role: string): Promise<void> {
    await this.read(agent);
    const path = this.path(agent);
    await writeFile(`${path}.new`, role, 'utf8');
    await rename(`${path}.new`, path);
  }

  private path(agent: string): string {
    if (!AGENT_NAME.test(agent)) throw new UnknownAgentError(agent);
    return join(this.agentsDir, agent, 'role.md');
  }
}
