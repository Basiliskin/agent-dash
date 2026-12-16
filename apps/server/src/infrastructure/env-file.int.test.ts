import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFileSync, statSync } from 'node:fs';
import { boardEnv, defaultEnvFile, envFilePath, FileEnvStore } from './env-file.js';

const home = () => mkdtempSync(join(tmpdir(), 'board-home-'));

describe('boardEnv', () => {
  it('reads the default file under the home folder, with variables already set winning', () => {
    const dir = home();
    mkdirSync(join(dir, '.config', 'agent-board'), { recursive: true });
    writeFileSync(defaultEnvFile(dir), '# Jira\nJIRA_EMAIL=me@acme.com\nJIRA_API_TOKEN="t0k"\nPORT=1\n');
    expect(boardEnv({ PORT: '4311' }, dir)).toEqual({
      JIRA_EMAIL: 'me@acme.com',
      JIRA_API_TOKEN: 't0k',
      PORT: '4311',
    });
  });

  it('reads the file AGENT_BOARD_ENV_FILE names, and needs it to be there', () => {
    const file = join(home(), 'board.env');
    writeFileSync(file, 'JIRA_EMAIL=other@acme.com\n');
    expect(boardEnv({ AGENT_BOARD_ENV_FILE: file }, home())).toMatchObject({ JIRA_EMAIL: 'other@acme.com' });
    expect(() => boardEnv({ AGENT_BOARD_ENV_FILE: join(home(), 'gone') }, home())).toThrow(/Cannot read the env file/);
  });

  it('gives the variables as they are when there is no default file', () => {
    expect(boardEnv({ PORT: '1' }, home())).toEqual({ PORT: '1' });
  });

  it('says why a default file that is there cannot be read', () => {
    const dir = home();
    mkdirSync(defaultEnvFile(dir), { recursive: true });
    expect(() => boardEnv({}, dir)).toThrow(/Cannot read the env file .*EISDIR/);
  });
});

describe('envFilePath', () => {
  it('is the file AGENT_BOARD_ENV_FILE names, else the default', () => {
    expect(envFilePath({ AGENT_BOARD_ENV_FILE: '/x/env' }, '/home')).toBe('/x/env');
    expect(envFilePath({}, '/home')).toBe(defaultEnvFile('/home'));
  });
});

describe(FileEnvStore.name, () => {
  it('reads nothing from a missing file, and makes it readable by its owner alone', async () => {
    const path = join(home(), '.config', 'agent-board', 'env');
    const store = new FileEnvStore(path);
    expect(await store.read()).toEqual({});
    await store.write({ TOKEN: 't0k' });
    expect(readFileSync(path, 'utf8')).toBe("TOKEN='t0k'\n");
    expect(statSync(path).mode & 0o777).toBe(0o600);
  });

  it('sets each variable on its own line, keeping every other line, and reads back what it wrote', async () => {
    const path = join(home(), 'env');
    writeFileSync(path, '# Remote\nexport AGENT_BOARD_REMOTE_HOST=old.ts.net\nPORT=4311', { mode: 0o644 });
    const store = new FileEnvStore(path);
    const values = { AGENT_BOARD_REMOTE_HOST: 'new.ts.net', HASH: "it's $2$x", ODD: "a'b`c", BREAK: 'one\ntwo' };
    await store.write(values);
    expect(readFileSync(path, 'utf8')).toBe(
      "# Remote\nAGENT_BOARD_REMOTE_HOST='new.ts.net'\nPORT=4311\nHASH=`it's $2$x`\nODD=\"a'b`c\"\nBREAK='one\ntwo'\n",
    );
    expect(await store.read()).toEqual({ ...values, PORT: '4311' });
    expect(statSync(path).mode & 0o777).toBe(0o600);
  });

  it('replaces every line of a quoted value that spans several, and only those', async () => {
    const path = join(home(), 'env');
    writeFileSync(path, "KEY='line one\nline two\nline three'\nPORT=1\nOPEN=\"never closed\nrest\n");
    const store = new FileEnvStore(path);
    await store.write({ KEY: 'new', OPEN: 'x' });
    expect(readFileSync(path, 'utf8')).toBe("KEY='new'\nPORT=1\nOPEN='x'\n");
    expect(await store.read()).toEqual({ KEY: 'new', PORT: '1', OPEN: 'x' });
  });

  it('refuses a value it could not write so it reads back the same, and a file it cannot read', async () => {
    const store = new FileEnvStore(join(home(), 'env'));
    await expect(store.write({ BAD: 'a\'b`c"d' })).rejects.toThrow('cannot be written to the env file');
    await expect(new FileEnvStore(home()).read()).rejects.toThrow(/EISDIR/);
  });
});
