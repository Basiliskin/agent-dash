import type { ToolchainView } from '@agent-board/events';
import type {
  DatabaseStep,
  InstallStep,
  Toolchain,
  ToolchainAccess,
  ToolchainBuildFolder,
  ToolchainFile,
} from './toolchain-ports.js';

/**
 * The toolchains a project turned on, from the files in `toolchains/`. Throws when one of them cannot be used, so
 * its task does not start without the tools it expects.
 */
export function projectToolchains(files: readonly ToolchainFile[], turnedOn: readonly string[]): Toolchain[] {
  return turnedOn.map((name) => {
    const file = files.find((f) => f.name === name);
    if (file && 'toolchain' in file) return file.toolchain;
    const problem = file ? file.problem : `there is no toolchain file toolchains/${name}.json`;
    throw new Error(`The project's toolchain ${name} cannot be used: ${problem}`);
  });
}

/**
 * What a session may use from its toolchains: every folder each one names, its websites and its variables. A
 * toolchain's build folder is the shared one, or with `buildPerTask` one inside the task's worktree, which the
 * session may write already. Unix sockets are open when any of them opens them.
 */
export function toolchainAccess(
  toolchains: readonly Toolchain[],
  buildPerTask: boolean,
  worktreePath: string,
): ToolchainAccess {
  const builds = toolchains.flatMap((t) => (t.buildFolder ? [t.buildFolder] : []));
  const buildEnv = Object.fromEntries(
    builds.map((b) => [b.variable, buildPerTask ? `${worktreePath}/${b.perTask}` : b.shared]),
  );
  return {
    read: unique(toolchains.flatMap((t) => t.read)),
    write: unique([...toolchains.flatMap((t) => t.write), ...(buildPerTask ? [] : builds.map((b) => b.shared))]),
    websites: unique(toolchains.flatMap((t) => t.websites)),
    env: { ...Object.fromEntries(toolchains.flatMap((t) => Object.entries(t.env))), ...buildEnv },
    ...(toolchains.some((t) => t.unixSockets === true) ? { unixSockets: true } : {}),
  };
}

/** The installs to run before a task starts, one for each toolchain that has one, in the order they were turned on. */
export function installSteps(toolchains: readonly Toolchain[]): InstallStep[] {
  return toolchains.flatMap((t) => (t.install ? [{ ...t.install, toolchain: t.name, env: t.env }] : []));
}

/** The database steps to run before a task that got a service starts, one for each toolchain that has them. */
export function databaseSteps(toolchains: readonly Toolchain[]): DatabaseStep[] {
  return toolchains.flatMap((t) => (t.migrate ? [{ ...t.migrate, toolchain: t.name, env: t.env }] : []));
}

/** How to start the project's app, from each toolchain that says, in the order they were turned on. */
export function startHints(toolchains: readonly Toolchain[]): string[] {
  return toolchains.flatMap((t) => (t.startHint === undefined ? [] : [t.startHint]));
}

/** The shared build folders a project's tasks write, by toolchain; none when each task builds in its own folder. */
export function sharedBuildFolders(
  toolchains: readonly Toolchain[],
  buildPerTask: boolean,
): { toolchain: string; buildFolder: ToolchainBuildFolder }[] {
  if (buildPerTask) return [];
  return toolchains.flatMap((t) => (t.buildFolder ? [{ toolchain: t.name, buildFolder: t.buildFolder }] : []));
}

/** Every file in `toolchains/`, as the Projects page's picker lists them. */
export function toolchainViews(files: readonly ToolchainFile[]): ToolchainView[] {
  return files.map((file) => {
    if ('problem' in file) return { name: file.name, problem: file.problem };
    const { description } = file.toolchain;
    return { name: file.name, ...(description === undefined ? {} : { description }) };
  });
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}
