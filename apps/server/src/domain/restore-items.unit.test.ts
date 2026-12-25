import { describe, expect, it } from 'vitest';
import type { BackupFile } from '@agent-board/events';
import { FILE, NEW_BOARD, OLD_BOARD, OLD_SECRETS, RENTBOOK, RENTBOOK_BEFORE_SERVICES } from './backup-fixtures.test.js';
import { hereProject, projectKey, restoreItems, type FolderFinds } from './restore-items.js';

const NO_FOLDERS: FolderFinds = new Map();

describe('restoreItems', () => {
  it('on a fresh board, adds everything, finding a moved folder by its name', () => {
    const folders: FolderFinds = new Map([
      ['/Users/me/code/rentbook', { status: 'moved', path: '/Users/me/workspace/rentbook' }],
    ]);
    const items = restoreItems(FILE, NEW_BOARD, undefined, folders);
    expect(items.map((i) => [i.key, i.kind, i.take])).toEqual([
      ['auto', 'differs', true],
      ['limits:defaults', 'differs', true],
      ['limits:agent:builder', 'differs', true],
      ['project:rentbook', 'new', true],
      ['project:scratch', 'same', false],
      ['schedule:nightly', 'new', true],
      ['webhook:sentry', 'new', true],
      ['webhook:ci', 'new', true],
    ]);
    expect(items[0]).toMatchObject({ name: 'Auto', backup: 'on', here: 'off', group: 'settings' });
    expect(items[1]).toMatchObject({ backup: '80 turns, task $2', here: 'nothing set' });
    expect(items[2]).toMatchObject({ name: 'builder’s limits', backup: '30 min' });
    expect(items[3]).toMatchObject({
      backup: 'rust · mysql · reviewer, security-reviewer review · normal · Jira RENT',
      folder: { status: 'moved', path: '/Users/me/workspace/rentbook', was: '/Users/me/code/rentbook' },
    });
    expect(items[3]?.here).toBeUndefined();
    expect(items[4]).toMatchObject({ backup: 'no toolchain · no services · no review steps · normal · issues off' });
    expect(items[4]?.folder).toBeUndefined();
    expect(items[5]).toMatchObject({ backup: '0 3 * * * · audit' });
    expect(items[6]).toMatchObject({ backup: 'investigator · rentbook · board-kept secret' });
    expect(items[7]).toMatchObject({ backup: 'builder · secret from CI_HOOK_SECRET' });
  });

  it('leaves a new project out until its folder is given, when it is not on this Mac', () => {
    const items = restoreItems(FILE, NEW_BOARD, undefined, NO_FOLDERS);
    expect(items.find((i) => i.key === 'project:rentbook')).toMatchObject({
      kind: 'new',
      take: false,
      folder: { status: 'missing', path: '', was: '/Users/me/code/rentbook' },
    });
  });

  it('finds nothing to do on the board the backup came from', () => {
    const items = restoreItems(FILE, OLD_BOARD, { backup: OLD_SECRETS, here: OLD_SECRETS }, NO_FOLDERS);
    expect(items.every((i) => i.kind === 'same' && !i.take)).toBe(true);
    expect(items.map((i) => i.key)).toContain('env:ATLASSIAN_TOKEN');
  });

  it('compares a project by its settings, in any case, never its folder', () => {
    const here = {
      ...OLD_BOARD,
      projects: [
        {
          ...{ ...RENTBOOK, id: 'p1' },
          name: 'RentBook',
          folder: '/x',
          color: '#000000',
          issues: { on: true, chain: 'build' },
        },
      ],
    };
    const item = restoreItems(FILE, here, undefined, NO_FOLDERS).find((i) => i.key === 'project:rentbook');
    expect(item).toMatchObject({
      kind: 'differs',
      take: true,
      here: 'rust · mysql · reviewer, security-reviewer review · normal · GitHub issues',
    });
    const same = { ...OLD_BOARD, projects: [{ ...{ ...RENTBOOK, id: 'p1' }, name: 'RentBook', folder: '/x' }] };
    expect(restoreItems(FILE, same, undefined, NO_FOLDERS).find((i) => i.key === 'project:rentbook')?.kind).toBe(
      'same',
    );
  });

  it('finds a project the same when the backup is older than services, and says nothing of them', () => {
    const only: BackupFile = { format: 'agent-board-backup', version: 1, madeAt: 'x' };
    const file = { ...only, projects: [RENTBOOK_BEFORE_SERVICES] };
    const [item] = restoreItems(file, OLD_BOARD, undefined, NO_FOLDERS);
    expect(item).toMatchObject({
      kind: 'same',
      backup: 'rust · reviewer, security-reviewer review · normal · Jira RENT',
      here: 'rust · mysql · reviewer, security-reviewer review · normal · Jira RENT',
    });
  });

  it('lists each secret by name only, keeping this Mac’s where they differ', () => {
    const here = { webhooks: { sentry: 'new-secret' }, env: { AGENT_BOARD_REMOTE_HOST: 'mini.tail.ts.net' } };
    const items = restoreItems(FILE, NEW_BOARD, { backup: OLD_SECRETS, here }, NO_FOLDERS).filter(
      (i) => i.group === 'secrets',
    );
    expect(items).toEqual([
      {
        key: 'env:AGENT_BOARD_REMOTE_HOST',
        group: 'secrets',
        name: 'AGENT_BOARD_REMOTE_HOST',
        backup: 'set',
        here: 'set',
        kind: 'differs',
        take: false,
      },
      { key: 'env:ATLASSIAN_TOKEN', group: 'secrets', name: 'ATLASSIAN_TOKEN', backup: 'set', kind: 'new', take: true },
      {
        key: 'webhook-secret:sentry',
        group: 'secrets',
        name: 'sentry’s webhook secret',
        backup: 'set',
        here: 'set',
        kind: 'differs',
        take: false,
      },
    ]);
  });

  it('lists only the parts the backup holds, and names an unknown limit as it is', () => {
    const only: BackupFile = { format: 'agent-board-backup', version: 1, madeAt: 'x' };
    expect(restoreItems(only, NEW_BOARD, undefined, NO_FOLDERS)).toEqual([]);
    const odd = {
      ...only,
      settings: { auto: false, limits: { defaults: { cardCostUsd: 5, odd: 3 } as never, agents: {} } },
    };
    expect(restoreItems(odd, NEW_BOARD, undefined, NO_FOLDERS)[1]?.backup).toBe('card $5, odd 3');
  });
});

describe('projectKey and hereProject', () => {
  it('match a project by its name in any case', () => {
    expect(projectKey('RentBook')).toBe('project:rentbook');
    expect(hereProject(OLD_BOARD, 'RENTBOOK')?.id).toBe('p1');
    expect(hereProject(NEW_BOARD, 'rentbook')).toBeUndefined();
  });
});
