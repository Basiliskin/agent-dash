// Toolchains as the application sees them, and the catalog that reads their files.

/** How a toolchain's dependencies install before a task starts, when its lock file is in the worktree. */
export interface ToolchainInstall {
  /** The lock file, at the top of the worktree, whose presence starts the install, such as `Cargo.lock`. */
  readonly lock: string;
  readonly command: string;
  readonly args: readonly string[];
}

/**
 * How a toolchain fills a task's own database before the task starts, when the project ticked a service and the file
 * `when` names is in the worktree. `newEnv` runs first when the task's `.env` was made from `.env.example`.
 */
export interface ToolchainMigrate {
  /** A file at the top of the worktree whose presence starts the steps, such as `artisan`. */
  readonly when: string;
  readonly newEnv?: { readonly command: string; readonly args: readonly string[] };
  readonly command: string;
  readonly args: readonly string[];
}

/** Where a toolchain builds: one folder shared by every task, or, when the project asks, one inside each worktree. */
export interface ToolchainBuildFolder {
  /** The variable the build tool reads its folder from, such as `CARGO_TARGET_DIR`. */
  readonly variable: string;
  /** The folder every task shares, absolute. */
  readonly shared: string;
  /** The folder inside the worktree a task builds in when the project builds per task, such as `target`. */
  readonly perTask: string;
}

/**
 * What a project's agents need to use one language's tools, as the user described it in its file, with every
 * folder absolute. It only ever adds named folders and websites to the sandbox.
 */
export interface Toolchain {
  readonly name: string;
  readonly description?: string;
  /** Folders and files agents may read but never write: the language's programs and their settings. */
  readonly read: readonly string[];
  /** Folders and files agents may write, and so read: download caches and lock files. */
  readonly write: readonly string[];
  /** Hosts agents' commands may reach, beside the npm registry. */
  readonly websites: readonly string[];
  /** Variables the session and the install get. */
  readonly env: Readonly<Record<string, string>>;
  readonly install?: ToolchainInstall;
  readonly migrate?: ToolchainMigrate;
  readonly buildFolder?: ToolchainBuildFolder;
  /**
   * Lets the task's tools bind and connect Unix sockets, inside the task's own socket folder only (macOS; Linux
   * ignores it). Never any other socket, such as Docker's or the SSH agent's.
   */
  readonly unixSockets?: boolean;
  /**
   * How to start an app in this language: one line of text for the agent, which the board never runs. `{{port}}` in
   * it stands for the task's port.
   */
  readonly startHint?: string;
}

/** A toolchain file, or why it cannot be used. */
export type ToolchainFile = { name: string; toolchain: Toolchain } | { name: string; problem: string };

export abstract class ToolchainCatalog {
  /** Every toolchain file, by name. */
  abstract list(): Promise<ToolchainFile[]>;
}

/** What a session may use beyond the sandbox's own folders, from every toolchain its project turned on. */
export interface ToolchainAccess {
  readonly read: readonly string[];
  readonly write: readonly string[];
  readonly websites: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  /** Set when a toolchain lets the task's tools use Unix sockets in the task's own socket folder. */
  readonly unixSockets?: true;
}

/** An install to run before a task starts, with the variables of the toolchain it comes from. */
export interface InstallStep extends ToolchainInstall {
  readonly toolchain: string;
  readonly env: Readonly<Record<string, string>>;
}

/** The database steps to run before a task starts, with the variables of the toolchain they come from. */
export interface DatabaseStep extends ToolchainMigrate {
  readonly toolchain: string;
  readonly env: Readonly<Record<string, string>>;
}

/** What one cleanup deleted from a shared build folder, and why it stopped early when it did. */
export interface CleanedFiles {
  readonly files: number;
  readonly bytes: number;
  readonly error?: string;
}

/** Deletes a project's own builds from a toolchain's shared build folder, keeping everything else there. */
export abstract class BuildFolders {
  /**
   * The names the builds of a checkout's own code go by in the build folder, read from the checkout. Resolves to
   * nothing when it does not know the folder's build tool; rejects when it cannot read the checkout.
   */
  abstract ownNames(input: {
    checkout: string;
    buildFolder: ToolchainBuildFolder;
  }): Promise<readonly string[] | undefined>;
  /** Deletes the builds going by those names from the shared folder, counting what went until a delete fails. */
  abstract clean(input: { buildFolder: ToolchainBuildFolder; names: readonly string[] }): Promise<CleanedFiles>;
}
