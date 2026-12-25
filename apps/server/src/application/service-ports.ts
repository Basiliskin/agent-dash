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
  /** The admin login, a secret: its value, and the variable `create` and `drop` get it in. Never shown nor recorded. */
  readonly admin?: { readonly as: string; readonly value: string };
  /** The program and arguments that make a task's own database; absent when the engine needs none. */
  readonly create?: readonly string[];
  /** The program and arguments that delete everything the task kept there. */
  readonly drop: readonly string[];
  /** The `.env` keys the service sets in a task's worktree. */
  readonly env: Readonly<Record<string, string>>;
}

/** A service file, or why it cannot be used. */
export type ServiceFile = { name: string; service: Service } | { name: string; problem: string };

export abstract class ServiceCatalog {
  /** Every service file, by name. */
  abstract list(): Promise<ServiceFile[]>;
}
