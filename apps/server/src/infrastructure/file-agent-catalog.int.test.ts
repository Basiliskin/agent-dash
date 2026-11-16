import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { UnknownAgentError } from '../application/ports.js';
import { FileAgentCatalog } from './file-agent-catalog.js';

function agentsDir(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'agents-'));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(dir, path, '..'), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

const settings = (extra: object = {}) =>
  JSON.stringify({ tools: ['Bash', 'Read'], maxTurns: 40, timeLimitMinutes: 20, ...extra });

describe(FileAgentCatalog.name, () => {
  it('reads an agent’s role, tools, model and limits from its folder', async () => {
    const catalog = new FileAgentCatalog(
      agentsDir({ 'builder/role.md': 'You build.', 'builder/agent.json': settings({ model: 'opus' }) }),
    );
    expect(await catalog.profile('builder')).toEqual({
      name: 'builder',
      role: 'You build.',
      tools: ['Bash', 'Read'],
      model: 'opus',
      maxTurns: 40,
      timeLimitMinutes: 20,
      mcp: [],
    });
  });

  it('reads the skills an agent lists, with the folder that holds them; none when the list is empty', async () => {
    const dir = agentsDir({
      'a/role.md': 'r',
      'a/agent.json': settings({ skills: ['pdf-forms'] }),
      'a/skills/pdf-forms/SKILL.md': 's',
      'b/role.md': 'r',
      'b/agent.json': settings({ skills: [] }),
    });
    const catalog = new FileAgentCatalog(dir);
    expect((await catalog.profile('a')).skills).toEqual({ folder: join(dir, 'a'), names: ['pdf-forms'] });
    expect(await catalog.profile('b')).not.toHaveProperty('skills');
  });

  it('lists every agent folder by name', async () => {
    const catalog = new FileAgentCatalog(
      agentsDir({
        'b/role.md': 'r',
        'b/agent.json': settings(),
        'a/role.md': 'r',
        'a/agent.json': settings(),
        'README.md': 'not an agent',
        '.hidden/role.md': 'not an agent',
      }),
    );
    expect((await catalog.list()).map((a) => a.name)).toEqual(['a', 'b']);
  });

  it('knows no agent by a name that could leave the agents folder, or that has no folder', async () => {
    const catalog = new FileAgentCatalog(agentsDir({}));
    await expect(catalog.profile('../etc')).rejects.toThrow(UnknownAgentError);
    await expect(catalog.profile('ghost')).rejects.toThrow('There is no agent named ghost');
  });

  it('passes on other read errors', async () => {
    const catalog = new FileAgentCatalog(agentsDir({ 'a/role.md': 'r', 'a/agent.json/x': 'a folder, not a file' }));
    await expect(catalog.profile('a')).rejects.toThrow('EISDIR');
  });

  it('refuses an agent.json without tools, limits or a text model', async () => {
    const files = {
      'a/agent.json': '{"tools":"Bash"}',
      'b/agent.json': 'null',
      'c/agent.json': settings({ maxTurns: 0 }),
      'd/agent.json': settings({ timeLimitMinutes: '20' }),
      'e/agent.json': settings({ model: 4 }),
      'f/agent.json': settings({ mcp: 'playwright' }),
      'g/agent.json': settings({ skills: ['../x'] }),
      'h/agent.json': settings({ skills: ['pdf-forms'] }),
      'i/agent.json': settings({ skills: ['pdf-forms'] }),
      'i/skills/pdf-forms/SKILL.md': 's',
      'i/skills/stray/SKILL.md': 's',
    };
    const roles = Object.fromEntries(Object.keys(files).map((path) => [path.replace('agent.json', 'role.md'), 'r']));
    const catalog = new FileAgentCatalog(agentsDir({ ...files, ...roles }));
    await expect(catalog.profile('a')).rejects.toThrow('needs "tools"');
    await expect(catalog.profile('b')).rejects.toThrow('needs "tools"');
    await expect(catalog.profile('c')).rejects.toThrow('needs "maxTurns"');
    await expect(catalog.profile('d')).rejects.toThrow('needs "timeLimitMinutes"');
    await expect(catalog.profile('e')).rejects.toThrow('needs "model"');
    await expect(catalog.profile('f')).rejects.toThrow('needs "mcp" to be a list of tool server names');
    await expect(catalog.profile('g')).rejects.toThrow('needs "skills" to be a list of skill folder names');
    await expect(catalog.profile('i')).rejects.toThrow('agents/i/skills/stray is not listed');
    await expect(catalog.profile('h')).rejects.toThrow(
      'lists the skill pdf-forms, but skills/pdf-forms/SKILL.md is missing',
    );
  });

  it('reads the starter agents committed in this repo', async () => {
    const catalog = new FileAgentCatalog(join(import.meta.dirname, '../../../../agents'));
    const agents = await catalog.list();
    expect(agents.map((a) => a.name)).toEqual([
      'builder',
      'checker',
      'griller',
      'investigator',
      'planner',
      'prototyper',
      'reviewer',
    ]);
    const web = agents.filter((a) => a.tools.includes('WebFetch')).map((a) => a.name);
    expect(web).toEqual(['investigator', 'planner']);
    expect(agents.filter((a) => a.mcp.length > 0).map((a) => [a.name, a.mcp])).toEqual([['checker', ['playwright']]]);
  });
});
