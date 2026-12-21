import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { afterEach, describe, expect, it } from 'vitest';
import { SESSION_VARIABLE, stopSessionProcesses } from './task-processes.js';

const started: ChildProcess[] = [];

/** A process carrying a session's mark, in a process group of its own; `ignoreTerm` makes it outlive SIGTERM. */
function leave(mark: string, ignoreTerm = false): ChildProcess {
  const code = `${ignoreTerm ? "process.on('SIGTERM', () => undefined);" : ''} setInterval(() => undefined, 1000)`;
  const child = spawn(process.execPath, ['-e', code], {
    detached: true,
    stdio: 'ignore',
    env: { ...process.env, [SESSION_VARIABLE]: mark },
  });
  started.push(child);
  return child;
}

const ended = (child: ChildProcess) =>
  child.exitCode !== null || child.signalCode !== null ? Promise.resolve() : once(child, 'exit');

afterEach(() => {
  for (const child of started.splice(0)) child.kill('SIGKILL');
});

describe('stopSessionProcesses', () => {
  it('stops every process carrying the session’s mark, and none carrying another', async () => {
    const left = [leave('t1/a'), leave('t1/a')];
    const other = leave('t1/b');
    await new Promise((resolve) => setTimeout(resolve, 300));
    await stopSessionProcesses('t1/a', 100);
    await Promise.all(left.map(ended));
    expect(left.map((child) => child.signalCode)).toEqual(['SIGTERM', 'SIGTERM']);
    expect(other.exitCode).toBeNull();
    expect(other.signalCode).toBeNull();
  });

  it('kills a process that outlives SIGTERM, and does nothing when none is left', async () => {
    const stubborn = leave('t2/a', true);
    await new Promise((resolve) => setTimeout(resolve, 300));
    await stopSessionProcesses('t2/a', 300);
    await ended(stubborn);
    expect(stubborn.signalCode).toBe('SIGKILL');
    await stopSessionProcesses('t2/a', 100);
  });
});
