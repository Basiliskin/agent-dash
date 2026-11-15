import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { TaskId } from '@agent-board/events';
import { TaskPorts } from '../application/ports.js';

/**
 * Gives each task a free port the first time it asks, and keeps it in `<dataDir>/ports/<taskId>`, so a resumed
 * session, even after a restart, gets the port its app already uses.
 */
export class FileTaskPorts extends TaskPorts {
  constructor(private readonly dataDir: string) {
    super();
  }

  async portFor(taskId: TaskId): Promise<number> {
    const file = join(this.dataDir, 'ports', taskId);
    const kept = Number(await readFile(file, 'utf8').catch(() => ''));
    if (Number.isInteger(kept) && kept > 0) return kept;
    const port = await freePort();
    await mkdir(join(this.dataDir, 'ports'), { recursive: true });
    await writeFile(file, String(port));
    return port;
  }
}

/** A port nothing listens on now, as the system picks one. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => {
        resolve(typeof address === 'object' && address !== null ? address.port : 0);
      });
    });
  });
}

/**
 * Stops whatever still listens on a task's port once its session ended: the app its agent started, which the
 * sandbox keeps the agent from stopping itself.
 */
export async function stopListeners(port: number): Promise<void> {
  const { stdout } = await promisify(execFile)('lsof', ['-t', '-i', `TCP:${String(port)}`, '-s', 'TCP:LISTEN']).catch(
    () => ({ stdout: '' }),
  );
  for (const pid of stdout
    .split('\n')
    .map(Number)
    .filter((n) => n > 0 && n !== process.pid)) {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      // It ended on its own meanwhile.
    }
  }
}
