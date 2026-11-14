import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { UnknownAgentError } from '../application/ports.js';
import { FileAgentInstructions } from './file-agent-instructions.js';

function agentsDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'agents-'));
  mkdirSync(join(dir, 'builder'));
  writeFileSync(join(dir, 'builder', 'role.md'), 'You build.\n');
  return dir;
}

describe(FileAgentInstructions.name, () => {
  it('reads and rewrites an agent’s role.md, leaving no temporary file', async () => {
    const dir = agentsDir();
    const instructions = new FileAgentInstructions(dir);
    expect(await instructions.read('builder')).toBe('You build.\n');
    await instructions.write('builder', 'You build and test.\n');
    expect(readFileSync(join(dir, 'builder', 'role.md'), 'utf8')).toBe('You build and test.\n');
    expect(existsSync(join(dir, 'builder', 'role.md.new'))).toBe(false);
  });

  it('refuses an agent that does not exist or has an invalid name, writing nothing', async () => {
    const dir = agentsDir();
    const instructions = new FileAgentInstructions(dir);
    await expect(instructions.read('planner')).rejects.toThrow(UnknownAgentError);
    await expect(instructions.write('planner', 'x')).rejects.toThrow(UnknownAgentError);
    expect(existsSync(join(dir, 'planner'))).toBe(false);
    await expect(instructions.read('../etc')).rejects.toThrow(UnknownAgentError);
  });

  it('passes on other read errors', async () => {
    const dir = agentsDir();
    mkdirSync(join(dir, 'reviewer', 'role.md'), { recursive: true });
    await expect(new FileAgentInstructions(dir).read('reviewer')).rejects.toThrow(/EISDIR/);
  });
});
