import { describe, expect, it } from 'vitest';
import type { Toolchain, ToolchainFile } from './toolchain-ports.js';
import {
  databaseSteps,
  installSteps,
  projectToolchains,
  sharedBuildFolders,
  startHints,
  toolchainAccess,
  toolchainViews,
} from './toolchains.js';

const RUST: Toolchain = {
  name: 'rust',
  description: 'Rust with cargo',
  read: ['/home/me/.cargo/bin', '/home/me/.rustup'],
  write: ['/home/me/.cargo/registry'],
  websites: ['crates.io', 'static.crates.io'],
  env: {},
  install: { lock: 'Cargo.lock', command: 'cargo', args: ['fetch'] },
  buildFolder: { variable: 'CARGO_TARGET_DIR', shared: '/home/me/.cache/cargo-target', perTask: 'target' },
};
const UV: Toolchain = {
  name: 'python-uv',
  read: ['/home/me/.local/bin/uv', '/home/me/.rustup'],
  write: ['/home/me/.cache/uv'],
  websites: ['pypi.org'],
  env: { UV_PYTHON_PREFERENCE: 'only-managed' },
  install: { lock: 'uv.lock', command: 'uv', args: ['sync', '--locked'] },
};
const BARE: Toolchain = { name: 'bare', read: [], write: [], websites: [], env: {} };
const FILES: ToolchainFile[] = [
  { name: 'rust', toolchain: RUST },
  { name: 'python-uv', toolchain: UV },
  { name: 'broken', problem: '"read" must be a list of folders' },
];

describe('projectToolchains', () => {
  it('gives the toolchains the project turned on, in its order', () => {
    expect(projectToolchains(FILES, ['python-uv', 'rust'])).toEqual([UV, RUST]);
    expect(projectToolchains(FILES, [])).toEqual([]);
  });

  it('refuses a toolchain whose file is broken or gone, so the task does not start without it', () => {
    expect(() => projectToolchains(FILES, ['broken'])).toThrow(
      'The project\'s toolchain broken cannot be used: "read" must be a list of folders',
    );
    expect(() => projectToolchains(FILES, ['go'])).toThrow(
      "The project's toolchain go cannot be used: there is no toolchain file toolchains/go.json",
    );
  });
});

describe('toolchainAccess', () => {
  it('joins every toolchain’s folders, websites and variables once, writing to the shared build folder', () => {
    expect(toolchainAccess([RUST, UV], false, '/wt/t1')).toEqual({
      read: ['/home/me/.cargo/bin', '/home/me/.rustup', '/home/me/.local/bin/uv'],
      write: ['/home/me/.cargo/registry', '/home/me/.cache/uv', '/home/me/.cache/cargo-target'],
      websites: ['crates.io', 'static.crates.io', 'pypi.org'],
      env: { UV_PYTHON_PREFERENCE: 'only-managed', CARGO_TARGET_DIR: '/home/me/.cache/cargo-target' },
    });
  });

  it('builds inside the worktree when the project builds per task, so the shared folder stays closed', () => {
    const access = toolchainAccess([RUST], true, '/wt/t1');
    expect(access.env).toEqual({ CARGO_TARGET_DIR: '/wt/t1/target' });
    expect(access.write).toEqual(['/home/me/.cargo/registry']);
  });

  it('opens nothing for a toolchain that names nothing', () => {
    expect(toolchainAccess([BARE], false, '/wt/t1')).toEqual({ read: [], write: [], websites: [], env: {} });
  });

  it('opens Unix sockets when any toolchain asks for them', () => {
    expect(toolchainAccess([BARE, { ...BARE, name: 'web', unixSockets: true }], false, '/wt/t1')).toEqual({
      ...{ read: [], write: [], websites: [], env: {} },
      unixSockets: true,
    });
    expect(toolchainAccess([BARE, { ...BARE, unixSockets: false }], false, '/wt/t1')).not.toHaveProperty('unixSockets');
  });
});

describe('sharedBuildFolders', () => {
  it('names each toolchain with a build folder, and none when every task builds in its own', () => {
    expect(sharedBuildFolders([RUST, BARE], false)).toEqual([{ toolchain: 'rust', buildFolder: RUST.buildFolder }]);
    expect(sharedBuildFolders([RUST, BARE], true)).toEqual([]);
  });
});

describe('databaseSteps', () => {
  it('gives each toolchain’s database steps with its variables, and none for one without', () => {
    const migrate = { when: 'artisan', command: 'php', args: ['artisan', 'migrate'] };
    const php: Toolchain = { ...BARE, name: 'php-composer', env: { COMPOSER_CACHE_DIR: '/c' }, migrate };
    expect(databaseSteps([RUST, php])).toEqual([
      { ...migrate, toolchain: 'php-composer', env: { COMPOSER_CACHE_DIR: '/c' } },
    ]);
  });
});

describe('installSteps', () => {
  it('gives each toolchain’s install with its variables, and none for one without', () => {
    expect(installSteps([RUST, BARE, UV])).toEqual([
      { lock: 'Cargo.lock', command: 'cargo', args: ['fetch'], toolchain: 'rust', env: {} },
      {
        lock: 'uv.lock',
        command: 'uv',
        args: ['sync', '--locked'],
        toolchain: 'python-uv',
        env: { UV_PYTHON_PREFERENCE: 'only-managed' },
      },
    ]);
  });
});

describe('startHints', () => {
  it('gives each toolchain’s hint in the order they were turned on, and nothing for one without', () => {
    const php = { ...BARE, name: 'php', startHint: 'serve {{port}}' };
    const go = { ...BARE, name: 'go', startHint: 'go run {{port}}' };
    expect(startHints([php, BARE, go])).toEqual(['serve {{port}}', 'go run {{port}}']);
    expect(startHints([BARE])).toEqual([]);
  });
});

describe('toolchainViews', () => {
  it('lists each file with its description, or why it cannot be used', () => {
    expect(toolchainViews(FILES)).toEqual([
      { name: 'rust', description: 'Rust with cargo' },
      { name: 'python-uv' },
      { name: 'broken', problem: '"read" must be a list of folders' },
    ]);
  });
});
