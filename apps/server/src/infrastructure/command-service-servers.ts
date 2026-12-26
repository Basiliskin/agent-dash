import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { connect } from 'node:net';
import { promisify } from 'node:util';
import { Passwords, ServiceServers, type ServiceRun } from '../application/service-ports.js';
import { withoutPasswordHash } from '../domain/remote-access.js';
import { withoutSecrets, type SecretVariables } from './secret-variables.js';

const run = promisify(execFile);

/** How long one of a service's commands may run. */
const COMMAND_MS = 60_000;
/** The most a command may print, in bytes: a `list` prints every key tasks left on Redis. */
const MAX_OUTPUT = 64 * 1024 * 1024;

/**
 * Reaches the services' servers from the Mac: a TCP connect to see one answers, and its commands run with no shell.
 * A command gets the server's environment without its secrets nor the password hash, and the admin login only in the
 * variable its service names.
 */
export class CommandServiceServers extends ServiceServers {
  constructor(
    /** The server variables holding secrets, which a command never gets but for its own admin login. */
    private readonly secrets: SecretVariables,
  ) {
    super();
  }

  answers(host: string, port: number, timeoutMs: number): Promise<boolean> {
    return new Promise((resolve) => {
      const socket = connect({ host, port });
      const settle = (answered: boolean) => {
        socket.destroy();
        resolve(answered);
      };
      socket.setTimeout(timeoutMs, () => {
        settle(false);
      });
      socket.once('connect', () => {
        settle(true);
      });
      socket.once('error', () => {
        settle(false);
      });
    });
  }

  async run(command: readonly string[], env: Readonly<Record<string, string>>): Promise<ServiceRun> {
    try {
      await this.output(command, env);
      return { ok: true };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { missing: true };
      // Never the error's message: it holds the whole command line, and so the task's password.
      const { stderr, stdout, code } = error as { stderr?: string; stdout?: string; code?: unknown };
      const output = [stderr, stdout].filter((t) => typeof t === 'string' && t !== '').join('\n');
      return { ok: false, output, ...(typeof code === 'number' ? { exitCode: code } : {}) };
    }
  }

  lines(command: readonly string[], env: Readonly<Record<string, string>>): Promise<string[] | undefined> {
    return this.output(command, env).then(
      (text) => text.split('\n').filter((line) => line !== ''),
      () => undefined,
    );
  }

  private async output(command: readonly string[], env: Readonly<Record<string, string>>): Promise<string> {
    const [program = '', ...args] = command;
    const base = withoutPasswordHash(withoutSecrets(process.env, await this.secrets()));
    const options = { env: { ...base, ...env }, timeout: COMMAND_MS, maxBuffer: MAX_OUTPUT };
    return (await run(program, args, options)).stdout;
  }
}

/** Passwords of 24 random bytes as hex: nothing in them needs quoting in SQL or a `.env`. */
export class RandomPasswords extends Passwords {
  make(): string {
    return randomBytes(24).toString('hex');
  }
}
