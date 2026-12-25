import { spawn } from 'node:child_process';
import { CheckRunner, type CheckSpec } from '../application/project-checks.js';
import { CHECK_OUTPUT_LINES, lastLines, type CheckRun } from '../domain/project-check.js';
import { withoutPasswordHash } from '../domain/remote-access.js';
import { withoutNpmSettings } from './git-workspaces.js';
import { endGroup, keepOutput, stopGroup } from './limited-command.js';
import { withoutSecrets, type SecretVariables } from './secret-variables.js';

/**
 * Runs a project's check with `sh -c` in the task's worktree, outside the sandbox, in a process group of its own. It
 * gets the environment an install gets (no secrets, npm settings or password hash) and the toolchains' variables.
 * When the command ends, or runs out of time, its whole group is stopped, so servers it left behind, such as
 * emulators, do not hold their ports for the next check.
 */
export class ShellCheckRunner extends CheckRunner {
  constructor(
    /** The server variables holding secrets, which the check, running the project's own code, never gets. */
    private readonly secrets?: SecretVariables,
  ) {
    super();
  }

  async run(spec: CheckSpec): Promise<CheckRun> {
    const env = { ...(await this.env()), ...spec.env };
    const started = Date.now();
    return new Promise((resolve) => {
      const child = spawn('sh', ['-c', spec.command], { cwd: spec.worktreePath, env, detached: true });
      const output = keepOutput(child);
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        endGroup(child.pid);
      }, spec.timeoutMs);
      let ended = false;
      const end = (exitCode: number | null, extra = ''): void => {
        if (ended) return;
        ended = true;
        clearTimeout(timer);
        stopGroup(child.pid, 'SIGTERM');
        const text = lastLines(output() + extra, CHECK_OUTPUT_LINES);
        const run = { command: spec.command, exitCode, durationMs: Date.now() - started, output: text };
        resolve(timedOut ? { ...run, passed: false, timedOut: true } : { ...run, passed: exitCode === 0 });
      };
      child.on('error', (error) => {
        end(null, `\nThe check could not start: ${error.message}`);
      });
      // On exit, not close: a server the command left running would hold its output open until it ends.
      child.on('exit', (code) => {
        end(code);
      });
    });
  }

  private async env(): Promise<NodeJS.ProcessEnv> {
    return withoutPasswordHash(withoutNpmSettings(withoutSecrets(process.env, (await this.secrets?.()) ?? new Set())));
  }
}
