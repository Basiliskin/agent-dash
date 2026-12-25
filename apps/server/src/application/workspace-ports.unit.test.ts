import { describe, expect, it } from 'vitest';
import { Workspaces, type WorktreeSpec } from './workspace-ports.js';

describe('Workspaces', () => {
  it('is the port that plans, prepares and removes a task’s worktree, with the installs it runs', async () => {
    const prepared: WorktreeSpec[] = [];
    class Planned extends Workspaces {
      plan(input: { repoPath: string; taskId: string }): { worktreePath: string; branch: string } {
        return { worktreePath: `${input.repoPath}-worktrees/${input.taskId}`, branch: `task/${input.taskId}` };
      }
      prepare(spec: WorktreeSpec): Promise<string[]> {
        prepared.push(spec);
        return Promise.resolve([]);
      }
      remove(): Promise<void> {
        return Promise.resolve();
      }
      mayExist(): boolean {
        return false;
      }
      hasMerged(): Promise<boolean> {
        return Promise.resolve(true);
      }
      commits(): Promise<string[]> {
        return Promise.resolve([]);
      }
    }
    const workspaces = new Planned();
    const planned = workspaces.plan({ repoPath: '/repo', taskId: 't1' });
    const install = { lock: 'uv.lock', command: 'uv', args: ['sync'], toolchain: 'python-uv', env: {} };
    await workspaces.prepare({ repoPath: '/repo', ...planned, installs: [install] });
    expect(prepared).toEqual([
      { repoPath: '/repo', worktreePath: '/repo-worktrees/t1', branch: 'task/t1', installs: [install] },
    ]);
  });
});
