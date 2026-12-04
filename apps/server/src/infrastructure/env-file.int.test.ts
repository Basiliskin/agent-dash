import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { boardEnv, defaultEnvFile } from './env-file.js';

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
