import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newAgent } from '../domain/new-agent.js';
import { FileAgentCatalog } from './file-agent-catalog.js';
import { FileAgentFolders } from './file-agent-folders.js';

const text = (s: string) => new TextEncoder().encode(s);

const AGENT = newAgent(
  {
    name: 'pdf-forms',
    role: 'Fills in PDF forms.',
    tools: ['Bash', 'Read'],
    maxTurns: 60,
    timeLimitMinutes: 30,
    model: 'sonnet',
    skill: {
      name: 'pdf-forms',
      files: [
        { path: 'SKILL.md', bytes: text('---\nname: pdf-forms\n---\nFill forms.\n') },
        { path: 'scripts/fill.py', bytes: text('print(1)\n') },
      ],
    },
  },
  [],
);

describe(FileAgentFolders.name, () => {
  it('writes role.md, agent.json and the skill, which the agent loader then reads', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agents-'));
    await new FileAgentFolders(dir).create(AGENT);
    const folder = join(dir, 'pdf-forms');
    expect(readFileSync(join(folder, 'skills/pdf-forms/scripts/fill.py'), 'utf8')).toBe('print(1)\n');
    expect(readdirSync(dir)).toEqual(['pdf-forms']);
    expect(await new FileAgentCatalog(dir).file('pdf-forms')).toEqual({
      name: 'pdf-forms',
      role: 'Fills in PDF forms.\n',
      tools: ['Bash', 'Read'],
      model: 'sonnet',
      limits: { maxTurns: 60, timeLimitMinutes: 30 },
      mcp: [],
      skills: { folder, names: ['pdf-forms'] },
    });
  });

  it('refuses a folder that already exists and leaves it as it was', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agents-'));
    mkdirSync(join(dir, 'pdf-forms'));
    writeFileSync(join(dir, 'pdf-forms/role.md'), 'Mine.');
    await expect(new FileAgentFolders(dir).create(AGENT)).rejects.toThrow('There is already an agent named pdf-forms');
    expect(readdirSync(join(dir, 'pdf-forms'))).toEqual(['role.md']);
  });

  it('leaves nothing behind when a file cannot be written', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agents-'));
    const clash = {
      ...AGENT,
      skill: { ...AGENT.skill, files: [...AGENT.skill.files, { path: 'SKILL.md/x', bytes: text('') }] },
    };
    await expect(new FileAgentFolders(dir).create(clash)).rejects.toThrow();
    expect(readdirSync(dir)).toEqual([]);
  });
});
