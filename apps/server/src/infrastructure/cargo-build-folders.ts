import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { lstat, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { BuildFolders, type CleanedFiles, type ToolchainBuildFolder } from '../application/toolchain-ports.js';

const run = promisify(execFile);

/** The folders of a cargo profile, such as `debug`, whose entries are named `<name>-<hash>`. */
const HASHED = ['deps', 'build', '.fingerprint', 'incremental', 'examples'];

/** The target name cargo gives every package's build script. */
const BUILD_SCRIPT = 'build-script-build';

/**
 * Deletes a Rust repo's own builds from cargo's shared target folder (`CARGO_TARGET_DIR`). Cargo builds the repo's
 * crates again for every worktree path, so each task adds a full set no later task uses; the downloaded crates'
 * builds are the same for every task and stay. A checkout's own names come from `cargo metadata --no-deps`: every
 * package and target. A file of another project with one of those names goes too, which costs only a rebuild.
 */
export class CargoBuildFolders extends BuildFolders {
  constructor(private readonly cargo = 'cargo') {
    super();
  }

  /** Every package and target name in the checkout's workspace, as written and with `-` as `_`, as cargo files them. */
  async ownNames(input: { checkout: string; buildFolder: ToolchainBuildFolder }): Promise<string[] | undefined> {
    if (input.buildFolder.variable !== 'CARGO_TARGET_DIR') return undefined;
    const { stdout } = await run(this.cargo, ['metadata', '--no-deps', '--format-version', '1', '--offline'], {
      cwd: input.checkout,
      maxBuffer: 64 * 1024 * 1024,
    });
    const metadata = JSON.parse(stdout) as { packages: { name: string; targets: { name: string }[] }[] };
    const names = metadata.packages
      .flatMap((p) => [p.name, ...p.targets.map((t) => t.name)])
      // Every package's build script has this name; its builds are under `build/<package>-<hash>` already.
      .filter((n) => n !== BUILD_SCRIPT);
    return [...new Set(names.flatMap((n) => [n, n.replaceAll('-', '_')]))];
  }

  clean(input: { buildFolder: ToolchainBuildFolder; names: readonly string[] }): Promise<CleanedFiles> {
    return deleteBuilds(input.buildFolder.shared, new Set(input.names));
  }
}

/** Deletes the named builds from every profile in the target folder, counting files and bytes until one fails. */
async function deleteBuilds(folder: string, names: ReadonlySet<string>): Promise<CleanedFiles> {
  const found = await ownEntries(folder, names);
  let files = 0;
  let bytes = 0;
  for (const path of found) {
    const size = await measure(path);
    try {
      await rm(path, { recursive: true, force: true });
    } catch (error) {
      return { files, bytes, error: error instanceof Error ? error.message : String(error) };
    }
    files += size.files;
    bytes += size.bytes;
  }
  return { files, bytes };
}

/** The paths of the named builds: in each profile's hashed folders, and the profile's own copies of the binaries. */
async function ownEntries(folder: string, names: ReadonlySet<string>): Promise<string[]> {
  const found: string[] = [];
  for (const profile of await profiles(folder)) {
    const binaries = (await entries(profile)).filter((e) => !HASHED.includes(e) && names.has(ownName(e)));
    found.push(...binaries.map((e) => join(profile, e)));
    for (const dir of HASHED.map((hashed) => join(profile, hashed))) {
      const builds = (await entries(dir)).filter((e) => names.has(ownName(withoutHash(e))));
      found.push(...builds.map((e) => join(dir, e)));
    }
  }
  return found;
}

/** The profile folders, such as `debug` or `aarch64-apple-darwin/release`: those holding a `deps` folder. */
async function profiles(folder: string): Promise<string[]> {
  const found: string[] = [];
  for (const dir of (await entries(folder)).map((e) => join(folder, e))) {
    const inner = existsSync(join(dir, 'deps')) ? [dir] : (await entries(dir)).map((e) => join(dir, e));
    found.push(...inner.filter((d) => existsSync(join(d, 'deps'))));
  }
  return found;
}

/** A build's name without its extensions and the `lib` cargo puts before a library's: `librent_core.rlib` → `rent_core`. */
function ownName(entry: string): string {
  const stem = entry.split('.')[0] ?? '';
  return stem.startsWith('lib') ? stem.slice(3) : stem;
}

/** The entry's name before cargo's hash and any extension: `rent_core-1f3c5bb6fa8f9081.d` → `rent_core`. */
function withoutHash(entry: string): string {
  const dot = entry.indexOf('.', 1);
  const stem = dot === -1 ? entry : entry.slice(0, dot);
  const dash = stem.lastIndexOf('-');
  return dash === -1 ? '' : stem.slice(0, dash);
}

async function entries(dir: string): Promise<string[]> {
  return readdir(dir).catch(() => []);
}

/** How many files the path holds and their bytes, not following links. */
async function measure(path: string): Promise<{ files: number; bytes: number }> {
  const stat = await lstat(path).catch(() => undefined);
  if (!stat) return { files: 0, bytes: 0 };
  if (!stat.isDirectory()) return { files: 1, bytes: stat.size };
  let files = 0;
  let bytes = 0;
  for (const entry of await entries(path)) {
    const inner = await measure(join(path, entry));
    files += inner.files;
    bytes += inner.bytes;
  }
  return { files, bytes };
}
