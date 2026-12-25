import { describe, expect, it } from 'vitest';
import {
  backupFile,
  boardBackedUp,
  boardRestored,
  checkBackupPicks,
  folderCandidates,
  MIN_PASSPHRASE,
  projectParts,
  sameJson,
  withServices,
} from './backup.js';
import { FILE, OLD_BOARD, RENTBOOK, RENTBOOK_BEFORE_SERVICES, SCRATCH, SEALED } from './backup-fixtures.test.js';

const ALL = { settings: true, projects: true, schedules: true, webhooks: true, secrets: true };
const NONE = { settings: false, projects: false, schedules: false, webhooks: false, secrets: false };
const ctx = { at: '2026-12-14T10:00:00.000Z', nextId: () => 'e1' };

describe('checkBackupPicks', () => {
  it('needs a part picked, and a long enough passphrase for secrets', () => {
    expect(() => {
      checkBackupPicks(NONE, undefined);
    }).toThrow('Pick at least one part to back up');
    expect(() => {
      checkBackupPicks({ ...NONE, secrets: true }, undefined);
    }).toThrow(`at least ${String(MIN_PASSPHRASE)} characters`);
    expect(() => {
      checkBackupPicks({ ...NONE, secrets: true }, 'short');
    }).toThrow('passphrase');
    expect(() => {
      checkBackupPicks({ ...NONE, secrets: true }, 'long enough now');
    }).not.toThrow();
    expect(() => {
      checkBackupPicks({ ...NONE, settings: true }, undefined);
    }).not.toThrow();
  });
});

describe('backupFile', () => {
  it('holds every part picked, without project ids', () => {
    expect(backupFile(OLD_BOARD, ALL, FILE.madeAt, { ...SEALED })).toEqual(FILE);
  });

  it('holds only the settings when only they are picked', () => {
    expect(Object.keys(backupFile(OLD_BOARD, { ...NONE, settings: true }, 'now'))).toEqual([
      'format',
      'version',
      'madeAt',
      'settings',
    ]);
  });

  it('holds only the parts picked, and secrets only once locked', () => {
    expect(backupFile(OLD_BOARD, { ...NONE, schedules: true, secrets: true }, 'now')).toEqual({
      format: 'agent-board-backup',
      version: 1,
      madeAt: 'now',
      schedules: OLD_BOARD.schedules,
    });
  });
});

describe('projectParts', () => {
  it('lists the parts of a project that differ from the backup’s', () => {
    expect(projectParts(RENTBOOK, { ...RENTBOOK, folder: '/elsewhere' })).toEqual([]);
    const fresh = {
      ...SCRATCH,
      name: 'rentbook',
      description: 'Rentals',
      issues: RENTBOOK.issues,
      review: RENTBOOK.review,
      buildPerTask: true,
    };
    expect(projectParts(fresh, RENTBOOK)).toEqual(['color', 'toolServers', 'toolchains', 'services']);
    const all = {
      ...fresh,
      description: 'x',
      issues: { on: false, chain: 'build' },
      review: { steps: [], strictness: 'light' as const },
    };
    expect(projectParts(all, RENTBOOK)).toEqual([
      'fields',
      'color',
      'issues',
      'toolServers',
      'toolchains',
      'services',
      'review',
    ]);
  });
});

describe('withServices', () => {
  it('keeps the backup’s services, or this board’s when the backup is older than services', () => {
    expect(withServices(SCRATCH, RENTBOOK).services).toEqual([]);
    expect(withServices(RENTBOOK_BEFORE_SERVICES, { ...RENTBOOK, services: ['redis'] })).toEqual({
      ...RENTBOOK,
      services: ['redis'],
    });
  });
});

describe('folderCandidates', () => {
  it('looks at the old path, then beside each of this board’s project folders', () => {
    expect(folderCandidates('/Users/me/code/rentbook/', ['/Users/me/workspace/scratch', '/Users/me/code/x'])).toEqual([
      '/Users/me/code/rentbook/',
      '/Users/me/workspace/rentbook',
      '/Users/me/code/rentbook',
    ]);
    expect(folderCandidates('/a/rentbook', [])).toEqual(['/a/rentbook']);
  });
});

describe('backup events', () => {
  it('record the parts picked, and what a restore brought back and what it did not', () => {
    expect(boardBackedUp(ALL, ctx)).toEqual({
      id: 'e1',
      type: 'board.backed_up',
      at: ctx.at,
      actor: { kind: 'user' },
      picks: ALL,
    });
    expect(boardRestored('then', ['Auto'], ['rentbook'], ctx)).toEqual({
      id: 'e1',
      type: 'board.restored',
      at: ctx.at,
      actor: { kind: 'user' },
      madeAt: 'then',
      restored: ['Auto'],
      failed: ['rentbook'],
    });
  });
});

describe('sameJson', () => {
  it('compares values whatever order their keys are in', () => {
    expect(sameJson({ a: 1, b: [1, { c: 2, d: 3 }] }, { b: [1, { d: 3, c: 2 }], a: 1 })).toBe(true);
    expect(sameJson([1, 2], [2, 1])).toBe(false);
    expect(sameJson(undefined, undefined)).toBe(true);
  });
});
