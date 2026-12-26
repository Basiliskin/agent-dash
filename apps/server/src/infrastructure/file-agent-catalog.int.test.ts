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
    expect(await catalog.file('builder')).toEqual({
      name: 'builder',
      role: 'You build.',
      tools: ['Bash', 'Read'],
      model: 'opus',
      limits: { maxTurns: 40, timeLimitMinutes: 20 },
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
    expect((await catalog.file('a')).skills).toEqual({ folder: join(dir, 'a'), names: ['pdf-forms'] });
    expect(await catalog.file('b')).not.toHaveProperty('skills');
  });

  it('reads whether an agent proposes cards or findings, and refuses any other value', async () => {
    const catalog = new FileAgentCatalog(
      agentsDir({
        'cutter/role.md': 'You cut.',
        'cutter/agent.json': settings({ makesCards: true }),
        'finder/role.md': 'You audit.',
        'finder/agent.json': settings({ makesCards: 'findings' }),
        'plain/role.md': 'You build.',
        'plain/agent.json': settings({ makesCards: false }),
        'odd/role.md': 'r',
        'odd/agent.json': settings({ makesCards: 'yes' }),
      }),
    );
    expect(await catalog.file('cutter')).toMatchObject({ makesCards: true });
    expect(await catalog.file('finder')).toMatchObject({ makesCards: 'findings' });
    expect(await catalog.file('plain')).not.toHaveProperty('makesCards');
    await expect(catalog.file('odd')).rejects.toThrow('needs "makesCards" to be true, false or "findings", when given');
  });

  it('reads whether an agent reviews, and refuses any other value', async () => {
    const catalog = new FileAgentCatalog(
      agentsDir({
        'judge/role.md': 'You review.',
        'judge/agent.json': settings({ reviews: true }),
        'plain/role.md': 'You build.',
        'plain/agent.json': settings({ reviews: false }),
        'odd/role.md': 'r',
        'odd/agent.json': settings({ reviews: 'yes' }),
      }),
    );
    expect(await catalog.file('judge')).toMatchObject({ reviews: true });
    expect(await catalog.file('plain')).not.toHaveProperty('reviews');
    await expect(catalog.file('odd')).rejects.toThrow('needs "reviews" to be true or false, when given');
  });

  it('reads whether the card stops after an agent by default, and how the next task starts', async () => {
    const catalog = new FileAgentCatalog(
      agentsDir({
        'stopper/role.md': 'r',
        'stopper/agent.json': settings({ checkpoint: true }),
        'keeper/role.md': 'r',
        'keeper/agent.json': settings({ checkpoint: true, then: 'continue' }),
        'plain/role.md': 'r',
        'plain/agent.json': settings({ checkpoint: false }),
        'bare/role.md': 'r',
        'bare/agent.json': settings(),
        'odd/role.md': 'r',
        'odd/agent.json': settings({ checkpoint: 'yes' }),
        'loose/role.md': 'r',
        'loose/agent.json': settings({ then: 'continue' }),
        'wrong/role.md': 'r',
        'wrong/agent.json': settings({ checkpoint: true, then: 'later' }),
      }),
    );
    expect(await catalog.file('stopper')).toMatchObject({ checkpoint: 'fresh' });
    expect(await catalog.file('keeper')).toMatchObject({ checkpoint: 'continue' });
    expect(await catalog.file('plain')).not.toHaveProperty('checkpoint');
    expect(await catalog.file('bare')).not.toHaveProperty('checkpoint');
    await expect(catalog.file('odd')).rejects.toThrow('needs "checkpoint" to be true or false, when given');
    await expect(catalog.file('loose')).rejects.toThrow('needs "then" to be "fresh" or "continue"');
    await expect(catalog.file('wrong')).rejects.toThrow('needs "then" to be "fresh" or "continue"');
  });

  it('leaves the limits an agent.json does not set to the defaults', async () => {
    const catalog = new FileAgentCatalog(agentsDir({ 'a/role.md': 'r', 'a/agent.json': '{"tools":[]}' }));
    expect((await catalog.file('a')).limits).toEqual({});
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
    await expect(catalog.file('../etc')).rejects.toThrow(UnknownAgentError);
    await expect(catalog.file('ghost')).rejects.toThrow('There is no agent named ghost');
  });

  it('passes on other read errors', async () => {
    const catalog = new FileAgentCatalog(agentsDir({ 'a/role.md': 'r', 'a/agent.json/x': 'a folder, not a file' }));
    await expect(catalog.file('a')).rejects.toThrow('EISDIR');
  });

  it('refuses an agent.json without tools, or with a limit that is not a positive number, or a model that is not text', async () => {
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
    await expect(catalog.file('a')).rejects.toThrow('needs "tools"');
    await expect(catalog.file('b')).rejects.toThrow('needs "tools"');
    await expect(catalog.file('c')).rejects.toThrow('needs "maxTurns" to be a positive number, when given');
    await expect(catalog.file('d')).rejects.toThrow('needs "timeLimitMinutes"');
    await expect(catalog.file('e')).rejects.toThrow('needs "model"');
    await expect(catalog.file('f')).rejects.toThrow('needs "mcp" to be a list of tool server names');
    await expect(catalog.file('g')).rejects.toThrow('needs "skills" to be a list of skill folder names');
    await expect(catalog.file('i')).rejects.toThrow('agents/i/skills/stray is not listed');
    await expect(catalog.file('h')).rejects.toThrow(
      'lists the skill pdf-forms, but skills/pdf-forms/SKILL.md is missing',
    );
  });

  it('reads the starter agents committed in this repo', async () => {
    const catalog = new FileAgentCatalog(join(import.meta.dirname, '../../../../agents'));
    const agents = await catalog.list();
    expect(agents.map((a) => a.name)).toEqual([
      'architect',
      'auditor',
      'builder',
      'checker',
      'design-reviewer',
      'griller',
      'guardrails-auditor',
      'inventor',
      'investigator',
      'planner',
      'product-reviewer',
      'prototyper',
      'reviewer',
      'routine-writer',
      'security-reviewer',
      'spec-writer',
      'ticket-writer',
    ]);
    expect(agents.filter((a) => a.reviews).map((a) => a.name)).toEqual([
      'design-reviewer',
      'reviewer',
      'security-reviewer',
    ]);
    expect(agents.map((a) => a.limits)).toEqual(agents.map(() => ({})));
    const web = agents.filter((a) => a.tools.includes('WebFetch')).map((a) => a.name);
    expect(web).toEqual(['architect', 'investigator', 'planner']);
    expect(agents.filter((a) => a.mcp.length > 0).map((a) => [a.name, a.mcp])).toEqual([
      ['builder', ['nimvarya']],
      ['checker', ['playwright']],
      ['design-reviewer', ['playwright']],
    ]);
  });

  it('has the checker try the browser before it installs or starts the app, and end with a note if it fails', async () => {
    const catalog = new FileAgentCatalog(join(import.meta.dirname, '../../../../agents'));
    const checker = (await catalog.list()).find((a) => a.name === 'checker');
    const role = checker?.role ?? '';
    const probe = role.indexOf('browser_navigate');
    expect(probe).toBeGreaterThan(-1);
    expect(probe).toBeLessThan(role.indexOf('Install what the app needs'));
    expect(probe).toBeLessThan(role.indexOf('start it'));
    expect(role).toMatch(/do not ask a question/);
    expect(role).toMatch(/under Left, the browser error/);
  });

  it('gives no file-editing tool to a starter agent whose role says it changes no files', async () => {
    const catalog = new FileAgentCatalog(join(import.meta.dirname, '../../../../agents'));
    const readOnly = (await catalog.list()).filter((a) => /you change no files/i.test(a.role));
    expect(readOnly.length).toBeGreaterThan(0);
    const editing = readOnly.filter((a) => a.tools.some((tool) => FILE_EDITING_TOOLS.includes(tool)));
    expect(editing.map((a) => [a.name, a.tools])).toEqual([]);
  });
});

/** Claude Code's tools that change files. A read-only agent may still have Bash, to run checks. */
const FILE_EDITING_TOOLS = ['Edit', 'MultiEdit', 'Write', 'NotebookEdit'];
