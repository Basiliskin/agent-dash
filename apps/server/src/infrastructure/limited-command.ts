import { spawn, type ChildProcess } from 'node:child_process';

/** The most output kept while a command runs, in characters: its last lines are all anyone reads. */
const KEPT_OUTPUT = 256 * 1024;
/** How long a process group told to stop gets to end before it is killed. */
const GRACE_MS = 5_000;

/** How a command with a time limit ended. A failed one gives the end of its output, or its exit code without any. */
export type LimitedRun = 'ran' | 'missing' | 'timed-out' | { failed: string };

/**
 * Runs a program with no shell, in a process group of its own, for at most `timeoutMs`: at the limit its whole group
 * is stopped, so a program it started cannot go on, nor keep the caller waiting. With no time left it never starts.
 */
export function runLimited(
  command: string,
  args: readonly string[],
  { timeoutMs, ...options }: { cwd: string; env: NodeJS.ProcessEnv; timeoutMs: number },
): Promise<LimitedRun> {
  if (timeoutMs <= 0) return Promise.resolve('timed-out');
  return new Promise((resolve) => {
    const child = spawn(command, args, { ...options, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const output = keepOutput(child);
    const timer = setTimeout(() => {
      endGroup(child.pid);
      resolve('timed-out');
    }, timeoutMs);
    child.on('error', (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      resolve(error.code === 'ENOENT' ? 'missing' : { failed: error.message });
    });
    // On exit, not close: a program the command left running would hold its output open until it ends.
    child.on('exit', (code, signal) => {
      clearTimeout(timer);
      stopGroup(child.pid, 'SIGTERM');
      // What it printed just before it ended may still be on its way.
      setImmediate(() => {
        resolve(code === 0 ? 'ran' : { failed: output().trim() || `it ended with ${String(code ?? signal)}` });
      });
    });
  });
}

/** Keeps the end of what a process prints on either stream, and gives what it has so far. */
export function keepOutput(child: ChildProcess): () => string {
  let output = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream?.on('data', (chunk: Buffer) => {
      output = (output + chunk.toString('utf8')).slice(-KEPT_OUTPUT);
    });
  }
  return () => output;
}

/** Tells a process group to stop, and kills what is left of it a little later. */
export function endGroup(pid: number | undefined): void {
  stopGroup(pid, 'SIGTERM');
  setTimeout(() => {
    stopGroup(pid, 'SIGKILL');
  }, GRACE_MS).unref();
}

/** Signals every process in the group; one already gone is fine. */
export function stopGroup(pid: number | undefined, signal: NodeJS.Signals): void {
  if (pid === undefined) return;
  try {
    process.kill(-pid, signal);
  } catch {
    // The group has ended already.
  }
}
