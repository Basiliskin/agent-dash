import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

/**
 * The variable every process of a session carries in its environment: the task's id and a mark of that session's
 * own, so stopping an ended session never reaches the next session of the same task.
 */
export const SESSION_VARIABLE = 'AGENT_BOARD_SESSION';

/** How long a process stopped with SIGTERM gets to end before it is killed. */
const GRACE_MS = 5_000;

/**
 * Stops every process still carrying a session's mark once the session ended: emulators, servers and watchers its
 * agent started. Claude Code runs each Bash command in a process group of its own, so stopping the session's group
 * never reaches them, and a command its shell left behind is no longer a child of anything the runner knows. Their
 * environment is the one mark they all keep. A process still there after a grace period is killed.
 */
export async function stopSessionProcesses(mark: string, graceMs = GRACE_MS): Promise<void> {
  const pids = await sessionProcesses(mark);
  if (pids.length === 0) return;
  signal(pids, 'SIGTERM');
  await new Promise((resolve) => setTimeout(resolve, graceMs).unref());
  signal(await sessionProcesses(mark), 'SIGKILL');
}

/** The processes whose environment carries the mark, never the server itself. */
async function sessionProcesses(mark: string): Promise<number[]> {
  // `e` adds each process's environment after its command, on macOS and Linux alike; `ww` keeps lines whole.
  const { stdout } = await promisify(execFile)('ps', ['axeww', '-o', 'pid=,command='], {
    maxBuffer: 64 * 1024 * 1024,
  }).catch(() => ({ stdout: '' }));
  return stdout
    .split('\n')
    .filter((line) => line.split(/\s+/).includes(`${SESSION_VARIABLE}=${mark}`))
    .map((line) => Number.parseInt(line.trim(), 10))
    .filter((pid) => pid > 0 && pid !== process.pid);
}

function signal(pids: number[], name: NodeJS.Signals): void {
  for (const pid of pids) {
    try {
      process.kill(pid, name);
    } catch {
      // It ended on its own meanwhile.
    }
  }
}
