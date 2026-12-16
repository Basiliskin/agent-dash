import { describe, expect, it } from 'vitest';
import type { RestoreItemView, RestorePreviewView } from '@agent-board/events';
import {
  BACKUP_PARTS,
  DEFAULT_PICKS,
  backupBlocked,
  backupFileName,
  folderChip,
  readBackupText,
  restoreChoice,
  restoreDraft,
  restoreGroups,
  restoreTakes,
} from './backup';

const item = (over: Partial<RestoreItemView>): RestoreItemView => ({
  key: 'auto',
  group: 'settings',
  name: 'Auto',
  backup: 'on',
  kind: 'differs',
  take: true,
  ...over,
});

const PREVIEW: RestorePreviewView = {
  madeAt: '2026-12-14T10:00:00.000Z',
  secrets: 'locked',
  items: [
    item({}),
    item({
      key: 'project:rentbook',
      group: 'projects',
      name: 'rentbook',
      kind: 'new',
      folder: { status: 'moved', path: '/w/rentbook', was: '/c/rentbook' },
    }),
    item({
      key: 'project:shop',
      group: 'projects',
      name: 'shop',
      kind: 'new',
      take: false,
      folder: { status: 'missing', path: '', was: '/c/shop' },
    }),
    item({ key: 'schedule:nightly', group: 'schedules', name: 'nightly', kind: 'same', take: false }),
  ],
};

describe('backup parts', () => {
  it('lists every part, and picks all but the secrets', () => {
    expect(BACKUP_PARTS.map((p) => p.key)).toEqual(['settings', 'projects', 'schedules', 'webhooks', 'secrets']);
    expect(DEFAULT_PICKS).toEqual({ settings: true, projects: true, schedules: true, webhooks: true, secrets: false });
  });

  it('says why a backup cannot be made yet', () => {
    const none = { settings: false, projects: false, schedules: false, webhooks: false, secrets: false };
    expect(backupBlocked(none, '')).toBe('Pick at least one part');
    expect(backupBlocked({ ...none, secrets: true }, '')).toBe('Type a passphrase to lock the secrets');
    expect(backupBlocked({ ...none, secrets: true }, 'x')).toBeUndefined();
    expect(backupBlocked(DEFAULT_PICKS, '')).toBeUndefined();
  });

  it('names the file by the day it was made', () => {
    expect(backupFileName('2026-12-14T10:00:00.000Z')).toBe('agent-board-backup-2026-12-14.json');
  });

  it('reads a file’s text as JSON, or says it is not', () => {
    expect(readBackupText('{"a":1}')).toEqual({ file: { a: 1 } });
    expect(readBackupText('nope')).toEqual({ error: 'This file is not a backup: it is not JSON.' });
  });
});

describe('restore choices', () => {
  it('start from the server’s suggestions, with a found folder filled in', () => {
    expect(restoreDraft(PREVIEW)).toEqual({
      auto: { take: true, folder: '' },
      'project:rentbook': { take: true, folder: '/w/rentbook' },
      'project:shop': { take: false, folder: '' },
      'schedule:nightly': { take: false, folder: '' },
    });
  });

  it('send only what is taken and not the same, with each new project’s folder', () => {
    const draft = {
      ...restoreDraft(PREVIEW),
      'project:shop': { take: true, folder: ' /w/shop ' },
      'schedule:nightly': { take: true, folder: '' },
    };
    expect(restoreTakes(PREVIEW, draft)).toEqual([
      { key: 'auto' },
      { key: 'project:rentbook', folder: '/w/rentbook' },
      { key: 'project:shop', folder: '/w/shop' },
    ]);
    expect(restoreTakes(PREVIEW, {})).toEqual([]);
  });

  it('let the user add a new item, or keep one of two that differ', () => {
    expect(PREVIEW.items.map(restoreChoice)).toEqual(['pick', 'add', 'add', 'same']);
  });

  it('group the items under their headings, leaving out empty groups', () => {
    expect(restoreGroups(PREVIEW.items).map((g) => [g.heading, g.items.length])).toEqual([
      ['Auto and limits', 1],
      ['Projects', 2],
      ['Schedules', 1],
    ]);
  });

  it('say where a project’s folder is', () => {
    expect(folderChip('found')).toEqual({ text: 'folder found', tone: 'tone-ok' });
    expect(folderChip('moved')).toEqual({ text: 'found by its name', tone: 'tone-info' });
    expect(folderChip('missing')).toEqual({ text: 'not on this Mac', tone: 'tone-warn' });
  });
});
