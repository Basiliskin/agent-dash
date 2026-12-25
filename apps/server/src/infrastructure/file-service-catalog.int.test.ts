import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FileServiceCatalog } from './file-service-catalog.js';

const ENV = { DB_ADMIN: 'top-secret', EMPTY: '', AGENT_BOARD_PASSWORD_HASH: 'the-hash' };
const GOOD = {
  description: 'A database',
  host: 'db.local',
  port: 5432,
  admin: { variable: 'DB_ADMIN', as: 'PGPASSWORD' },
  create: ['make', '{{host}}', '{{port}}', '{{task}}', '{{password}}'],
  drop: ['drop', '{{task}}'],
  list: ['list', '{{host}}', '{{port}}'],
  env: { DB_DATABASE: '{{task}}' },
};

const shipped = resolve(import.meta.dirname, '../../../../services');

function folder(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'services-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
}

/** Why the good file with these fields changed cannot be used; nothing when it can. */
async function problemWith(changed: object): Promise<string | undefined> {
  const dir = folder({ 's.json': JSON.stringify({ ...GOOD, ...changed }) });
  const [listed] = await new FileServiceCatalog(dir, ENV).list();
  return listed && 'problem' in listed ? listed.problem : undefined;
}

describe(FileServiceCatalog.name, () => {
  it('reads each service with its admin login from the board’s variables, sorted by name', async () => {
    const bare = { host: '::1', port: 6379, drop: ['cli', '{{task}}'], env: { PREFIX: '{{task}}:' } };
    const dir = folder({ 'pg.json': JSON.stringify(GOOD), 'bare.json': JSON.stringify(bare), 'compose.yml': 'x' });
    expect(await new FileServiceCatalog(dir, ENV).list()).toEqual([
      { name: 'bare', service: { name: 'bare', ...bare } },
      { name: 'pg', service: { ...GOOD, name: 'pg', admin: { as: 'PGPASSWORD', value: 'top-secret' } } },
    ]);
  });

  it('lists a file it cannot read with the reason, and nothing for a missing folder', async () => {
    expect(await new FileServiceCatalog(folder({ 'x.json': '{', 'y.json': '[]' }), ENV).list()).toEqual([
      { name: 'x', problem: expect.stringContaining('it is not JSON') as string },
      { name: 'y', problem: 'it must be an object' },
    ]);
    expect(await new FileServiceCatalog('/no/such/folder', ENV).list()).toEqual([]);
  });

  it.each([
    [{ description: 3 }, '"description" must be text'],
    [{ host: undefined }, 'it needs "host"'],
    [{ host: '-oProxy' }, 'it needs "host"'],
    [{ host: 'http://db' }, 'it needs "host"'],
    [{ port: '3306' }, 'it needs "port"'],
    [{ port: 0 }, 'it needs "port"'],
    [{ port: 65536 }, 'it needs "port"'],
    [{ port: 1.5 }, 'it needs "port"'],
    [{ drop: undefined }, '"drop" must be a list of text'],
    [{ drop: [] }, '"drop" must be a list of text'],
    [{ drop: ['', '{{task}}'] }, '"drop" must be a list of text'],
    [{ drop: ['drop', 'everything'] }, '"drop" must name {{task}}'],
    [{ drop: ['drop', '{{task}}', '{{password}}'] }, '"drop" cannot use {{password}}'],
    [{ create: 'make {{task}}' }, '"create" must be a list of text'],
    [{ create: ['make'] }, '"create" must name {{task}}'],
    [{ create: ['make', '{{task}}', '{{user}}'] }, '"create" has {{user}}: it can use only {{task}}'],
    [{ list: 'show' }, '"list" must be a list of text'],
    [{ list: ['show', '{{task}}'] }, '"list" has {{task}}: it can use only {{host}}, {{port}}'],
    [{ list: ['show', '{{password}}'] }, '"list" has {{password}}'],
    [{ env: undefined }, '"env" must be an object'],
    [{ env: {} }, '"env" must name at least one .env key'],
    [{ env: { 'NOT A NAME': 'x' } }, '"env" must map each variable name to its text'],
    [{ env: { DB_PORT: 3306 } }, '"env" must map each variable name to its text'],
    [{ env: { DB: '{{ task }}' } }, '"env" has {{ task }}'],
    [{ admin: 'root' }, '"admin" must be an object'],
    [{ admin: { variable: 'DB_ADMIN' } }, '"admin" needs "variable"'],
    [{ admin: { variable: 'NOT A NAME', as: 'X' } }, '"admin" needs "variable"'],
    [{ admin: { variable: 'UNSET', as: 'X' } }, 'its admin login needs UNSET set'],
    [{ admin: { variable: 'EMPTY', as: 'X' } }, 'its admin login needs EMPTY set'],
    [{ admin: { variable: 'AGENT_BOARD_PASSWORD_HASH', as: 'X' } }, "cannot be the board's password hash"],
  ])('says what is wrong with %j, never the admin login', async (changed, problem) => {
    const found = await problemWith(changed);
    expect(found).toContain(problem);
    expect(found).not.toMatch(/top-secret|the-hash/);
  });

  it('ships MySQL, which needs its admin password set, and Redis on a port of its own', async () => {
    const names = [
      'DB_CONNECTION',
      'DB_HOST',
      'DB_PORT',
      'DB_DATABASE',
      'DB_USERNAME',
      'DB_PASSWORD',
      'DB_URL',
      'DATABASE_URL',
      'DB_SOCKET',
    ];
    const [mysql, redis] = await new FileServiceCatalog(shipped, { AGENT_BOARD_MYSQL_ADMIN_PASSWORD: 'pw' }).list();
    expect(mysql).toMatchObject({ name: 'mysql', service: { port: 3306, admin: { as: 'MYSQL_PWD', value: 'pw' } } });
    expect(mysql && 'service' in mysql && Object.keys(mysql.service.env)).toEqual(names);
    expect(mysql).toMatchObject({ service: { env: { DB_URL: '', DATABASE_URL: '', DB_SOCKET: '' } } });
    expect(redis).toMatchObject({ service: { env: { REDIS_URL: '' } } });
    expect(redis).toMatchObject({
      name: 'redis',
      service: { port: 6380, env: { REDIS_PREFIX: '{{task}}:', CACHE_PREFIX: '{{task}}:cache:' } },
    });
    expect(await new FileServiceCatalog(shipped, {}).list()).toMatchObject([
      { name: 'mysql', problem: expect.stringContaining('AGENT_BOARD_MYSQL_ADMIN_PASSWORD') as string },
      { name: 'redis', service: {} },
    ]);
  });

  it('ships commands that list only tasks’ names, and a Redis drop whose failure shows', async () => {
    const files = await new FileServiceCatalog(shipped, { AGENT_BOARD_MYSQL_ADMIN_PASSWORD: 'pw' }).list();
    const [mysql, redis] = files.flatMap((file) => ('service' in file ? [file.service] : []));
    // MySQL reads \_ in a LIKE as a plain underscore; a bare _ would match any character.
    expect(mysql?.list?.at(-1)).toBe(
      String.raw`--execute=SHOW DATABASES LIKE 'task\_%'; SELECT User FROM mysql.user WHERE User LIKE 'task\_%'`,
    );
    expect(redis?.list?.slice(-3)).toEqual(['--scan', '--pattern', 'task_*']);
    // Without -e, redis-cli exits with 0 when Redis refuses the command, and a failed drop would pass for a done one.
    expect(redis?.drop).toContain('-e');
  });
});
