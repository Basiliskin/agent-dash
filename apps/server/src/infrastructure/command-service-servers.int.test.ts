import { afterEach, describe, expect, it, vi } from 'vitest';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CommandServiceServers, RandomPasswords } from './command-service-servers.js';

const servers = new CommandServiceServers(() => Promise.resolve(new Set(['BOARD_SECRET'])));

/** A program in a folder of its own that runs `body` with sh. */
function program(body: string): string {
  const path = join(mkdtempSync(join(tmpdir(), 'svc-bin-')), 'client');
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
  return path;
}

function listening(): Promise<Server> {
  return new Promise((resolve) => {
    const server = createServer((socket) => {
      socket.end();
    });
    server.listen(0, '127.0.0.1', () => {
      resolve(server);
    });
  });
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe(CommandServiceServers.name, () => {
  it('sees a listener answer, and a closed port not', async () => {
    const server = await listening();
    const { port } = server.address() as AddressInfo;
    expect(await servers.answers('127.0.0.1', port, 1000)).toBe(true);
    await new Promise((resolve) => server.close(resolve));
    expect(await servers.answers('127.0.0.1', port, 1000)).toBe(false);
  });

  it('gives up on a host that never answers once its time is out', async () => {
    // A documentation address: nothing routes there, so the connect hangs until the timeout.
    expect(await servers.answers('192.0.2.1', 3306, 50)).toBe(false);
  });

  it('runs a command that succeeds, with its variables and without the server’s secrets', async () => {
    const seen = join(mkdtempSync(join(tmpdir(), 'svc-seen-')), 'env');
    vi.stubEnv('BOARD_SECRET', 't0k');
    vi.stubEnv('BOARD_PLAIN', 'kept');
    const client = program(`/usr/bin/env > "$1"`);
    expect(await servers.run([client, seen], { MYSQL_PWD: 'admin' })).toEqual({ ok: true });
    const env = readFileSync(seen, 'utf8');
    expect(env).toContain('MYSQL_PWD=admin');
    expect(env).toContain('BOARD_PLAIN=kept');
    expect(env).not.toContain('BOARD_SECRET');
  });

  it('gives a failed command’s output, never its arguments', async () => {
    const client = program('echo "ERROR 1045: Access denied" >&2\necho "out"\nexit 1');
    expect(await servers.run([client, "IDENTIFIED BY 'pw-secret'"], {})).toEqual({
      ok: false,
      output: 'ERROR 1045: Access denied\n\nout\n',
      exitCode: 1,
    });
    expect(await servers.run([program('exit 2')], {})).toEqual({ ok: false, output: '', exitCode: 2 });
    expect(await servers.run([program('kill -9 $$')], {})).toEqual({ ok: false, output: '' });
  });

  it('gives the lines a command prints, and nothing when it fails', async () => {
    const list = program('echo "$ADMIN"\necho\necho two');
    expect(await servers.lines([list], { ADMIN: 'one' })).toEqual(['one', 'two']);
    expect(await servers.lines([program('echo one\nexit 1')], {})).toBeUndefined();
  });

  it('says a program that is not there is missing', async () => {
    expect(await servers.run(['/nowhere/mysql', '--version'], {})).toEqual({ missing: true });
  });
});

describe(RandomPasswords.name, () => {
  it('makes a new 48-digit hex password each time', () => {
    const passwords = new RandomPasswords();
    const one = passwords.make();
    expect(one).toMatch(/^[0-9a-f]{48}$/);
    expect(passwords.make()).not.toBe(one);
  });
});
