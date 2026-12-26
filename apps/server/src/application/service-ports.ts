// Services as the application sees them, and the catalog that reads their files.

/**
 * A database server the user runs, such as MySQL, as its file in `services/` describes it. The templates may hold
 * `{{task}}`, the name of the task's own database, `{{password}}`, the task's own password, `{{host}}` and `{{port}}`.
 */
export interface Service {
  readonly name: string;
  readonly description?: string;
  readonly host: string;
  readonly port: number;
  /** The admin login, a secret: its value, and the variable the commands get it in. Never shown nor recorded. */
  readonly admin?: { readonly as: string; readonly value: string };
  /** The program and arguments that make a task's own database; absent when the engine needs none. */
  readonly create?: readonly string[];
  /** The program and arguments that delete everything the task kept there. */
  readonly drop: readonly string[];
  /** The program and arguments that print the name of every task's database there, one a line, or its keys. */
  readonly list?: readonly string[];
  /** The `.env` keys the service sets in a task's worktree. */
  readonly env: Readonly<Record<string, string>>;
}

/** A service file, or why it cannot be used. */
export type ServiceFile = { name: string; service: Service } | { name: string; problem: string };

export abstract class ServiceCatalog {
  /** Every service file, by name. */
  abstract list(): Promise<ServiceFile[]>;
}

/**
 * How one of a service's commands ended: its output when it failed, never its arguments, which hold the password, and
 * its exit code unless it was stopped.
 */
export type ServiceRun = { ok: true } | { ok: false; output: string; exitCode?: number } | { missing: true };

/** The servers the services run on, as the server reaches them. */
export abstract class ServiceServers {
  /** Whether something answers on the host and port within the time. */
  abstract answers(host: string, port: number, timeoutMs: number): Promise<boolean>;
  /** Runs a service's command, with no shell, with the variables in `env` beside the server's own. */
  abstract run(command: readonly string[], env: Readonly<Record<string, string>>): Promise<ServiceRun>;
  /** As `run`, for the lines the command prints; nothing when it fails. */
  abstract lines(
    command: readonly string[],
    env: Readonly<Record<string, string>>,
  ): Promise<readonly string[] | undefined>;
}

/** Makes each task's own database password. */
export abstract class Passwords {
  /** A new random password, safe to put inside quotes in SQL. */
  abstract make(): string;
}
