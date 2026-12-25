import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { endGroup, keepOutput, runLimited, stopGroup } from './limited-command.js';

const cwd = mkdtempSync(join(tmpdir(), 'limited-'));
const sh = (script: string, timeoutMs = 10_000) =>
  runLimited('/bin/sh', ['-c', script], { cwd, env: { PATH: process.env['PATH'] }, timeoutMs });

describe('runLimited', () => {
  it('tells a run that worked, one that failed with its output or its code, and a missing program', async () => {
    expect(await sh('exit 0')).toBe('ran');
    expect(await sh('echo out; echo wrong >&2; exit 3')).toEqual({
      failed: expect.stringContaining('wrong') as string,
    });
    expect(await sh('exit 3')).toEqual({ failed: 'it ended with 3' });
    expect(await sh('kill -KILL $$')).toEqual({ failed: 'it ended with SIGKILL' });
    expect(await runLimited('/no/such/program', [], { cwd, env: {}, timeoutMs: 1000 })).toBe('missing');
    expect(await runLimited(cwd, [], { cwd, env: {}, timeoutMs: 1000 })).toEqual({
      failed: expect.stringContaining('EACCES') as string,
    });
  });

  it('stops at the limit everything the command started, without waiting for it', async () => {
    const started = Date.now();
    expect(await sh('(sleep 1.5; echo late > late) & echo up > up; wait', 500)).toBe('timed-out');
    expect(Date.now() - started).toBeLessThan(1400);
    expect(readFileSync(join(cwd, 'up'), 'utf8')).toBe('up\n');
    await new Promise((resolve) => setTimeout(resolve, 1800));
    expect(() => readFileSync(join(cwd, 'late'))).toThrow('ENOENT');
  });

  it('does not wait for a program the command left running', async () => {
    const started = Date.now();
    expect(await sh('sleep 5 & exit 0')).toBe('ran');
    expect(Date.now() - started).toBeLessThan(4000);
  });

  it('starts nothing with no time left', async () => {
    expect(await sh('echo x > never', 0)).toBe('timed-out');
    expect(() => readFileSync(join(cwd, 'never'))).toThrow('ENOENT');
  });
});

describe('a process group', () => {
  it.each([
    [endGroup.name, endGroup],
    [
      stopGroup.name,
      (pid?: number) => {
        stopGroup(pid, 'SIGTERM');
      },
    ],
  ])('is told to stop by %s, which does nothing for one that never started or has ended', async (_, stop) => {
    const child = spawn('/bin/sleep', ['20'], { detached: true });
    const exited = once(child, 'exit');
    stop(child.pid);
    expect(await exited).toEqual([null, 'SIGTERM']);
    expect(() => {
      stop(child.pid);
      stop(undefined);
    }).not.toThrow();
  });
});

describe('keepOutput', () => {
  it('keeps only the end of a long output', async () => {
    const child = spawn('/bin/sh', ['-c', 'head -c 300000 /dev/zero | tr "\\0" a; echo end']);
    const output = keepOutput(child);
    await once(child, 'close');
    expect(output()).toHaveLength(256 * 1024);
    expect(output().endsWith('aend\n')).toBe(true);
  });
});
