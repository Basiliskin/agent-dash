import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileAgentCatalog } from './file-agent-catalog.js';

function agentsDir(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'agents-'));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(dir, path, '..'), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

describe(FileAgentCatalog.name, () => {
  it('reads an agent’s role and tools from its folder', async () => {
    const catalog = new FileAgentCatalog(
      agentsDir({ 'builder/role.md': 'You build.', 'builder/agent.json': '{"tools":["Bash","Read"]}' }),
    );
    expect(await catalog.profile('builder')).toEqual({ role: 'You build.', tools: ['Bash', 'Read'] });
    expect(await catalog.role('builder')).toBe('You build.');
  });

  it('refuses names that could leave the agents folder', async () => {
    await expect(new FileAgentCatalog(agentsDir({})).profile('../etc')).rejects.toThrow('Invalid agent name');
  });

  it('refuses an agent.json without a tool list', async () => {
    const catalog = new FileAgentCatalog(
      agentsDir({ 'a/role.md': 'r', 'a/agent.json': '{"tools":"Bash"}', 'b/role.md': 'r', 'b/agent.json': 'null' }),
    );
    await expect(catalog.profile('a')).rejects.toThrow('needs "tools"');
    await expect(catalog.profile('b')).rejects.toThrow('needs "tools"');
  });

  it('reads the builder agent committed in this repo', async () => {
    const catalog = new FileAgentCatalog(join(import.meta.dirname, '../../../../agents'));
    expect((await catalog.profile('builder')).tools).toContain('Bash');
  });
});
