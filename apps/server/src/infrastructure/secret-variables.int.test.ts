import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { secretVariables, withoutSecrets } from './secret-variables.js';

const folder = (files: Record<string, string>): string => {
  const dir = mkdtempSync(join(tmpdir(), 'board-files-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
};

describe('secretVariables', () => {
  it('names the variables tool server, webhook and service files read secrets from, skipping files it cannot read', async () => {
    const tools = folder({
      'atlassian.json': JSON.stringify({ url: 'u', basicAuth: { user: 'JIRA_EMAIL', token: 'JIRA_API_TOKEN' } }),
      'local.json': JSON.stringify({ command: 'x', env: { KEY: 'LOCAL_KEY' }, headers: 'not an object' }),
      'remote.json': JSON.stringify({ url: 'u', headers: { Authorization: 'REMOTE_TOKEN' } }),
      'broken.json': '{',
      'list.json': '[]',
      'notes.txt': JSON.stringify({ env: { A: 'NOT_READ' } }),
    });
    const hooks = folder({ 'build.json': JSON.stringify({ secretEnv: 'BUILD_SECRET' }), 'own.json': '{}' });
    const services = folder({
      'mysql.json': JSON.stringify({ port: 'broken elsewhere', admin: { variable: 'MYSQL_ADMIN', as: 'MYSQL_PWD' } }),
      'redis.json': '{}',
      'odd.json': JSON.stringify({ admin: 'text' }),
    });
    const names = await secretVariables({ toolsDir: tools, webhooksDir: hooks, servicesDir: services })();
    expect([...names].sort()).toEqual([
      'BUILD_SECRET',
      'JIRA_API_TOKEN',
      'JIRA_EMAIL',
      'LOCAL_KEY',
      'MYSQL_ADMIN',
      'REMOTE_TOKEN',
    ]);
    const gone = join(tools, 'gone');
    expect(await secretVariables({ toolsDir: gone, webhooksDir: gone, servicesDir: gone })()).toEqual(new Set());
  });
});

describe('withoutSecrets', () => {
  it('drops the named variables and keeps the rest', () => {
    expect(withoutSecrets({ PATH: '/bin', JIRA_API_TOKEN: 't' }, new Set(['JIRA_API_TOKEN']))).toEqual({
      PATH: '/bin',
    });
  });
});
