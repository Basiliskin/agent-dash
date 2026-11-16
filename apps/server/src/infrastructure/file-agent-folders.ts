import { randomUUID } from 'node:crypto';
import { access, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { AgentFolders } from '../application/ports.js';
import { DomainError } from '../domain/card.js';
import type { NewAgent } from '../domain/new-agent.js';

/**
 * Writes a new `agents/<name>/` whole: role.md, agent.json, and the skill under `skills/<skill>/`. The folder is
 * built under a hidden name and then renamed into place, so the agent loader never sees half an agent, and a folder
 * that already exists is never touched.
 */
export class FileAgentFolders extends AgentFolders {
  constructor(private readonly agentsDir: string) {
    super();
  }

  async create(agent: NewAgent): Promise<void> {
    const target = join(this.agentsDir, agent.name);
    if (await exists(target)) throw new DomainError(`There is already an agent named ${agent.name}`);
    const draft = join(this.agentsDir, `.new-${agent.name}-${randomUUID()}`);
    try {
      await this.write(draft, agent);
      await rename(draft, target);
    } finally {
      await rm(draft, { recursive: true, force: true });
    }
  }

  private async write(folder: string, agent: NewAgent): Promise<void> {
    const skill = join(folder, 'skills', agent.skill.name);
    await mkdir(skill, { recursive: true });
    await writeFile(join(folder, 'role.md'), agent.role, 'utf8');
    await writeFile(join(folder, 'agent.json'), `${JSON.stringify(agent.settings, null, 2)}\n`, 'utf8');
    for (const file of agent.skill.files) {
      const path = join(skill, file.path);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, file.bytes);
    }
  }
}

async function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}
