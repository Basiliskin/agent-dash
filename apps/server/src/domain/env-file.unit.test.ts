import { describe, expect, it } from 'vitest';
import { withEnvKeys } from './env-file.js';

describe('withEnvKeys', () => {
  it('sets a key on the line that sets it, keeping the other lines and the final newline', () => {
    const text = 'APP_NAME=Shop\nDB_HOST=localhost\nLAST=1\n';
    expect(withEnvKeys(text, { DB_HOST: '127.0.0.1' })).toBe('APP_NAME=Shop\nDB_HOST=127.0.0.1\nLAST=1\n');
  });

  it('removes later lines that set the key again, which would win over the first', () => {
    const text = 'DB_HOST=a\nDB_PORT=1\nexport DB_HOST=b\n# DB_HOST=c\nDB_HOST=d';
    expect(withEnvKeys(text, { DB_HOST: 'own' })).toBe('DB_HOST=own\nDB_PORT=1\n# DB_HOST=c');
  });

  it('blanks a key set to nothing', () => {
    expect(withEnvKeys('DB_URL=mysql://me@db/shop\n', { DB_URL: '' })).toBe('DB_URL=\n');
  });

  it('reads an export line as setting its key', () => {
    expect(withEnvKeys('export DB_PORT=1\n', { DB_PORT: '3306' })).toBe('DB_PORT=3306\n');
  });

  it('uncomments a commented-out key when no line sets it', () => {
    const text = 'DB_CONNECTION=sqlite\n# DB_HOST=127.0.0.1\n#DB_PORT=3306\n';
    expect(withEnvKeys(text, { DB_HOST: 'db', DB_PORT: '3307' })).toBe(
      'DB_CONNECTION=sqlite\nDB_HOST=db\nDB_PORT=3307\n',
    );
  });

  it('prefers the line that sets a key over a commented one', () => {
    expect(withEnvKeys('# DB_HOST=a\nDB_HOST=b\n', { DB_HOST: 'c' })).toBe('# DB_HOST=a\nDB_HOST=c\n');
  });

  it('adds a missing key at the end, on a line of its own', () => {
    expect(withEnvKeys('APP_NAME=Shop', { REDIS_PREFIX: 'task_ab:' })).toBe('APP_NAME=Shop\nREDIS_PREFIX=task_ab:\n');
    expect(withEnvKeys('APP_NAME=Shop', { APP_NAME: 'Mine' })).toBe('APP_NAME=Mine');
  });

  it('starts an empty text with the keys alone', () => {
    expect(withEnvKeys('', { A: '1', B: '2' })).toBe('A=1\nB=2\n');
    expect(withEnvKeys('', {})).toBe('');
  });

  it('quotes a value that needs it, escaping quotes, backslashes and dollars', () => {
    expect(withEnvKeys('', { A: 'two words', B: 'a#b', C: 'say "hi" \\ $HOME', D: '' })).toBe(
      'A="two words"\nB="a#b"\nC="say \\"hi\\" \\\\ \\$HOME"\nD=\n',
    );
  });
});
