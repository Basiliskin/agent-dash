// Toolchains as the application sees them, and the catalog that reads their files.

/** How a toolchain's dependencies install before a task starts, when its lock file is in the worktree. */
export interface ToolchainInstall {
  /** The lock file, at the top of the worktree, whose presence starts the install, such as `Cargo.lock`. */
  readonly lock: string;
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
  readonly buildFolder?: ToolchainBuildFolder;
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
}

/** An install to run before a task starts, with the variables of the toolchain it comes from. */
export interface InstallStep extends ToolchainInstall {
  readonly toolchain: string;
  readonly env: Readonly<Record<string, string>>;
}
