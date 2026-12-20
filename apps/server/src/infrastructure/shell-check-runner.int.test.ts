import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ShellCheckRunner } from './shell-check-runner.js';

const folders: string[] = [];

function worktree(): string {
  const dir = mkdtempSync(join(tmpdir(), 'board-check-'));
  folders.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
  delete process.env['BOARD_CHECK_SECRET'];
  delete process.env['AGENT_BOARD_PASSWORD_HASH'];
});

const spec = (command: string, timeoutMs = 10_000) => ({ worktreePath: worktree(), command, timeoutMs, env: {} });

describe(ShellCheckRunner.name, () => {
  it('runs the command with sh in the worktree, and passes when it exits 0', async () => {
    const run = await new ShellCheckRunner().run(spec('pwd && echo out && echo err >&2'));
    expect(run).toMatchObject({ passed: true, exitCode: 0 });
    expect(run.output).toContain('board-check-');
    expect(run.output).toContain('out\nerr');
    expect(run.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('fails with the exit code, keeping only the last 200 lines of output', async () => {
    const run = await new ShellCheckRunner().run(spec('seq 1 500; exit 3'));
    expect(run).toMatchObject({ command: 'seq 1 500; exit 3', passed: false, exitCode: 3 });
    expect(run.output.split('\n')).toHaveLength(200);
    expect(run.output.endsWith('500')).toBe(true);
  });

  it('gives the toolchain’s variables, never the secrets, npm settings or password hash', async () => {
    process.env['BOARD_CHECK_SECRET'] = 'shh';
    process.env['AGENT_BOARD_PASSWORD_HASH'] = 'hash';
    const runner = new ShellCheckRunner(() => Promise.resolve(new Set(['BOARD_CHECK_SECRET'])));
    const command = 'echo "java=$JAVA_HOME secret=$BOARD_CHECK_SECRET hash=$AGENT_BOARD_PASSWORD_HASH"';
    const run = await runner.run({ ...spec(command), env: { JAVA_HOME: '/opt/jdk' } });
    expect(run.output).toBe('java=/opt/jdk secret= hash=');
  });

  it('stops a check that runs past its time limit, with whatever it left running', async () => {
    const dir = worktree();
    const command = `(sleep 30; echo late > ${join(dir, 'late')}) & echo started; sleep 30`;
    const run = await new ShellCheckRunner().run({ worktreePath: dir, command, timeoutMs: 300, env: {} });
    expect(run).toMatchObject({ passed: false, exitCode: null, timedOut: true, output: 'started' });
    expect(() => readFileSync(join(dir, 'late'))).toThrow();
  });

  it('stops what a passing check left running, so it does not hold its ports', async () => {
    const dir = worktree();
    const run = await new ShellCheckRunner().run({
      worktreePath: dir,
      command: `(sleep 1; echo late > ${join(dir, 'late')}) & echo done`,
      timeoutMs: 10_000,
      env: {},
    });
    expect(run).toMatchObject({ passed: true, output: 'done' });
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(() => readFileSync(join(dir, 'late'))).toThrow();
  });

  it('fails a check whose folder is gone, saying it could not start', async () => {
    const run = await new ShellCheckRunner().run({ ...spec('true'), worktreePath: join(tmpdir(), 'no-such-board-wt') });
    expect(run).toMatchObject({ passed: false, exitCode: null });
    expect(run.output).toContain('The check could not start');
  });
});
