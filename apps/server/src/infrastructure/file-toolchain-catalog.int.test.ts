import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FileToolchainCatalog } from './file-toolchain-catalog.js';

function folder(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'toolchains-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
}

const HOME = '/Users/me';
const file = (fields: object) => JSON.stringify(fields);

async function problemOf(fields: unknown): Promise<string | undefined> {
  const [listed] = await new FileToolchainCatalog(folder({ 't.json': JSON.stringify(fields) }), HOME).list();
  return listed && 'problem' in listed ? listed.problem : undefined;
}

describe(FileToolchainCatalog.name, () => {
  it('reads each toolchain with ~/ as the home folder, sorted by name, skipping other files', async () => {
    const dir = folder({
      'rust.json': file({
        description: 'Rust',
        read: ['~/.cargo/bin', '/opt/rust/'],
        write: ['~/.cargo/registry'],
        websites: ['crates.io'],
        env: { RUST_BACKTRACE: '1', CARGO_HOME: '~/.cargo' },
        install: { lock: 'Cargo.lock', command: ['cargo', 'fetch', '--locked'] },
        buildFolder: { variable: 'CARGO_TARGET_DIR', shared: '~/.cache/cargo-target', perTask: 'target' },
      }),
      'bare.json': file({}),
      'notes.txt': 'not a toolchain',
      'Bad Name.json': file({}),
    });
    expect(await new FileToolchainCatalog(dir, HOME).list()).toEqual([
      { name: 'bare', toolchain: { name: 'bare', read: [], write: [], websites: [], env: {} } },
      {
        name: 'rust',
        toolchain: {
          name: 'rust',
          description: 'Rust',
          read: ['/Users/me/.cargo/bin', '/opt/rust'],
          write: ['/Users/me/.cargo/registry'],
          websites: ['crates.io'],
          env: { RUST_BACKTRACE: '1', CARGO_HOME: '/Users/me/.cargo' },
          install: { lock: 'Cargo.lock', command: 'cargo', args: ['fetch', '--locked'] },
          buildFolder: { variable: 'CARGO_TARGET_DIR', shared: '/Users/me/.cache/cargo-target', perTask: 'target' },
        },
      },
    ]);
  });

  it('lists a file it cannot use with the reason, and nothing for a missing folder', async () => {
    expect(await new FileToolchainCatalog(folder({ 'x.json': '{' }), HOME).list()).toMatchObject([
      { name: 'x', problem: expect.stringContaining('it is not JSON') as string },
    ]);
    expect(await new FileToolchainCatalog('/no/such/folder', HOME).list()).toEqual([]);
    expect(await problemOf([])).toBe('it must be an object');
    expect(await problemOf({ description: 3 })).toBe('"description" must be text');
    expect(await problemOf({ read: 'x' })).toBe('"read" must be a list of folders');
    expect(await problemOf({ write: ['cache'] })).toBe('"write" has cache: a folder must be absolute or start with ~/');
    expect(await problemOf({ websites: ['https://crates.io'] })).toContain('"websites" must be a list of host names');
    expect(await problemOf({ env: { 'NOT A NAME': 'x' } })).toBe('"env" must map each variable name to its text');
    expect(await problemOf({ env: [] })).toBe('"env" must be an object');
  });

  it('refuses a folder that holds the whole home folder: a toolchain names what it opens', async () => {
    for (const path of ['~/', '~/.', '/Users', '/', '/Users/me/']) {
      expect(await problemOf({ read: [path] })).toContain('which holds the whole home folder');
    }
    expect(await problemOf({ read: ['/Users/meow'] })).toBeUndefined();
  });

  it('refuses an install or build folder it cannot run or place', async () => {
    const lock = 'the lock file at the top of the repo';
    expect(await problemOf({ install: { lock: 'ui/package-lock.json', command: ['npm'] } })).toContain(lock);
    expect(await problemOf({ install: { lock: 'Cargo.lock', command: [] } })).toContain('"install" needs "command"');
    expect(await problemOf({ install: { lock: 'Cargo.lock', command: [''] } })).toContain('"install" needs "command"');
    const build = { variable: 'CARGO_TARGET_DIR', shared: '~/.cache/t', perTask: 'target' };
    expect(await problemOf({ buildFolder: { ...build, variable: '1X' } })).toContain('needs "variable"');
    expect(await problemOf({ buildFolder: { ...build, shared: 3 } })).toContain('needs "shared"');
    for (const perTask of ['', '/tmp/t', '../t', 3]) {
      expect(await problemOf({ buildFolder: { ...build, perTask } })).toContain('needs "perTask"');
    }
  });

  it('reads the database steps, with or without a step for a new .env', async () => {
    const migrate = {
      when: 'artisan',
      newEnv: ['php', 'artisan', 'key:generate'],
      command: ['php', 'artisan', 'migrate'],
    };
    const [both] = await new FileToolchainCatalog(folder({ 't.json': file({ migrate }) }), HOME).list();
    expect(both).toMatchObject({
      toolchain: {
        migrate: {
          when: 'artisan',
          newEnv: { command: 'php', args: ['artisan', 'key:generate'] },
          command: 'php',
          args: ['artisan', 'migrate'],
        },
      },
    });
    const only = { when: 'manage.py', command: ['python', 'manage.py', 'migrate'] };
    const [one] = await new FileToolchainCatalog(folder({ 't.json': file({ migrate: only }) }), HOME).list();
    expect(one).toMatchObject({
      toolchain: { migrate: { when: 'manage.py', command: 'python', args: ['manage.py', 'migrate'] } },
    });
  });

  it('refuses database steps it cannot run', async () => {
    const command = ['php', 'artisan', 'migrate'];
    expect(await problemOf({ migrate: 'php artisan migrate' })).toBe('"migrate" must be an object');
    for (const when of [undefined, '', 'app/artisan', 3]) {
      expect(await problemOf({ migrate: { when, command } })).toContain('"migrate" needs "when"');
    }
    for (const bad of [undefined, [], [''], 'php']) {
      expect(await problemOf({ migrate: { when: 'artisan', command: bad } })).toContain('"migrate" needs "command"');
    }
    expect(await problemOf({ migrate: { when: 'artisan', command, newEnv: [] } })).toContain(
      '"migrate" has "newEnv", which must be',
    );
  });

  it('opens Unix sockets only for a file that sets "unixSockets" to true', async () => {
    const socketsOf = async (fields: object) => {
      const [listed] = await new FileToolchainCatalog(folder({ 't.json': file(fields) }), HOME).list();
      return listed && 'toolchain' in listed ? listed.toolchain.unixSockets : 'refused';
    };
    expect(await socketsOf({ unixSockets: true })).toBe(true);
    expect(await socketsOf({ unixSockets: false })).toBeUndefined();
    expect(await socketsOf({})).toBeUndefined();
    expect(await problemOf({ unixSockets: 'yes' })).toBe('"unixSockets" must be true or false');
  });

  it('reads how to start the app as written, and refuses anything but one line with the port', async () => {
    const startHint = 'Start `php artisan serve --port={{port}}`.';
    const [listed] = await new FileToolchainCatalog(folder({ 't.json': file({ startHint }) }), HOME).list();
    expect(listed).toMatchObject({ toolchain: { startHint } });
    for (const bad of [3, null, '', 'a {{port}}\nb', 'a {{port}}\rb', 'php artisan serve']) {
      expect(await problemOf({ startHint: bad })).toBe(
        '"startHint" must be one line of text with {{port}}, the task\'s port',
      );
    }
  });

  it('reads the board’s own toolchains without a problem', async () => {
    const files = await new FileToolchainCatalog(resolve(import.meta.dirname, '../../../../toolchains'), HOME).list();
    expect(files.map((f) => ('problem' in f ? f.problem : f.name))).toEqual([
      'firebase-web',
      'php-composer',
      'python-uv',
      'rust',
    ]);
    const firebase = files.find((f) => f.name === 'firebase-web');
    expect(firebase && 'toolchain' in firebase && firebase.toolchain.unixSockets).toBe(true);
    expect(files.find((f) => f.name === 'php-composer')).toMatchObject({
      toolchain: {
        read: [],
        write: ['/Users/me/.cache/composer'],
        env: { COMPOSER_CACHE_DIR: '/Users/me/.cache/composer' },
        install: { lock: 'composer.lock', command: 'composer', args: ['install', '--no-interaction'] },
        migrate: {
          when: 'artisan',
          newEnv: { command: 'php', args: ['artisan', 'key:generate', '--force'] },
          command: 'php',
          args: ['artisan', 'migrate', '--seed', '--force'],
        },
        startHint: expect.stringContaining('php artisan serve --port={{port}}') as string,
      },
    });
    const hinted = files.filter((f) => 'toolchain' in f && f.toolchain.startHint !== undefined);
    expect(hinted.map((f) => f.name)).toEqual(['php-composer']);
  });
});
