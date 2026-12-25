import { execFile } from 'node:child_process';
import { GitHubLogin, type GitHubLoginState } from '../../application/routines/ports.js';

const CHECK_TIMEOUT_MS = 15_000;
const STATUS = ['auth', 'status', '--hostname', 'github.com'];

/**
 * Asks `gh auth status` whether this machine is signed in to github.com, the only host a routine reads; a login on a
 * GitHub Enterprise host does not count. It fails when any of several accounts is broken, so one that works is enough.
 */
export class GhLogin extends GitHubLogin {
  constructor(private readonly ghBin: string) {
    super();
  }

  check(): Promise<GitHubLoginState> {
    return new Promise<GitHubLoginState>((resolve) => {
      execFile(this.ghBin, STATUS, { timeout: CHECK_TIMEOUT_MS }, (error, stdout, stderr) => {
        resolve(error === null ? 'connected' : stateOf(error, `${stdout}\n${stderr}`.trim()));
      });
      // A program the system refuses to run throws at once.
    }).catch((error: unknown) => ({ state: 'failed', why: String(error) }));
  }
}

function stateOf(error: Error & { code?: unknown }, output: string): GitHubLoginState {
  if (error.code === 'ENOENT') return { state: 'not_connected', why: 'the GitHub CLI, gh, is not installed.' };
  if (output.includes('✓ Logged in to github.com')) return 'connected';
  if (/not logged in(?:to)? (?:to )?any/i.test(output)) {
    return { state: 'not_connected', why: 'gh is not signed in to github.com.' };
  }
  return { state: 'failed', why: output === '' ? error.message : output };
}
