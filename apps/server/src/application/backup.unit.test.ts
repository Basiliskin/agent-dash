import { describe, expect, it } from 'vitest';
import type { BackupPicks } from '@agent-board/events';
import { createProject } from '../domain/project.js';
import { backupApp, type BackupApp } from './backup-fakes.test.js';
import { BackupOpener, MakeBackupCommand, PreviewRestoreQuery } from './backup.js';

const NONE: BackupPicks = { settings: false, projects: false, schedules: false, webhooks: false, secrets: false };
const ALL: BackupPicks = { settings: true, projects: true, schedules: true, webhooks: true, secrets: true };
const PASS = 'a long passphrase';

function addProject(t: BackupApp, name: string, folder: string): void {
  t.app.projectStore.save(createProject({ name, description: '', folder }, t.app.cards.context()));
}

describe('MakeBackupHandler', () => {
  it('makes a file of the parts picked, records what was picked, and never the file', async () => {
    const t = backupApp();
    addProject(t, 'rentbook', '/code/rentbook');
    const file = await t.backup.execute(new MakeBackupCommand({ ...NONE, settings: true, projects: true }));
    expect(file).toMatchObject({
      format: 'agent-board-backup',
      version: 1,
      madeAt: t.app.clock.at,
      settings: { auto: true },
    });
    expect(file.projects?.map((p) => p.name)).toEqual(['rentbook']);
    expect(file.secrets).toBeUndefined();
    expect(t.log.events).toEqual([
      {
        id: expect.any(String) as string,
        type: 'board.backed_up',
        at: t.app.clock.at,
        actor: { kind: 'user' },
        picks: { ...NONE, settings: true, projects: true },
      },
    ]);
  });

  it('locks the secrets with the passphrase, and refuses them without a long one', async () => {
    const t = backupApp();
    t.envFile.values = { TOKEN: 't' };
    const file = await t.backup.execute(new MakeBackupCommand(ALL, PASS));
    expect(file.secrets?.data).toBe('{"webhooks":{},"env":{"TOKEN":"t"}}');
    await expect(t.backup.execute(new MakeBackupCommand(ALL))).rejects.toThrow('passphrase');
    await expect(t.backup.execute(new MakeBackupCommand(NONE))).rejects.toThrow('Pick at least one part');
    expect(t.log.events).toHaveLength(1);
  });
});

describe('PreviewRestoreHandler', () => {
  async function backupOfOldMac(): Promise<unknown> {
    const old = backupApp();
    addProject(old, 'rentbook', '/old/code/rentbook');
    addProject(old, 'shop', '/old/code/shop');
    addProject(old, 'gone', '/old/code/gone');
    old.envFile.values = { TOKEN: 't' };
    return JSON.parse(JSON.stringify(await old.backup.execute(new MakeBackupCommand(ALL, PASS)))) as unknown;
  }

  it('compares the backup with this board, finding each new project’s folder here', async () => {
    const file = await backupOfOldMac();
    const t = backupApp();
    addProject(t, 'scratch', '/new/work/scratch');
    t.app.repos.problems.set('/old/code/rentbook', 'not a folder');
    t.app.repos.problems.set('/old/code/gone', 'not a folder');
    t.app.repos.problems.set('/new/work/gone', 'not a folder');
    const preview = await t.preview.execute(new PreviewRestoreQuery(file));
    expect(preview.secrets).toBe('locked');
    const folders = preview.items
      .filter((i) => i.group === 'projects')
      .map((i) => [i.name, i.folder?.status, i.folder?.path]);
    expect(folders).toEqual([
      ['rentbook', 'moved', '/new/work/rentbook'],
      ['shop', 'found', '/old/code/shop'],
      ['gone', 'missing', ''],
    ]);
  });

  it('lists the secrets once the passphrase opens them, and refuses a wrong one', async () => {
    const file = await backupOfOldMac();
    const t = backupApp();
    const open = await t.preview.execute(new PreviewRestoreQuery(file, PASS));
    expect(open.secrets).toBe('open');
    expect(open.items.filter((i) => i.group === 'secrets').map((i) => i.key)).toEqual(['env:TOKEN']);
    await expect(t.preview.execute(new PreviewRestoreQuery(file, 'not the passphrase'))).rejects.toThrow(
      'does not open',
    );
    expect((await t.preview.execute(new PreviewRestoreQuery(file, ''))).secrets).toBe('locked');
  });

  it('says a backup holds no secrets, and refuses a file that is not a backup', async () => {
    const t = backupApp();
    const file = await t.backup.execute(new MakeBackupCommand({ ...NONE, settings: true }));
    expect((await t.preview.execute(new PreviewRestoreQuery(file, PASS))).secrets).toBe('none');
    await expect(t.preview.execute(new PreviewRestoreQuery({ hello: 1 }))).rejects.toThrow('not an Agent Board backup');
  });
});

describe(BackupOpener.name, () => {
  it('gives the file, this board, the secrets it opened and the items compared', async () => {
    const t = backupApp();
    t.envFile.values = { TOKEN: 't' };
    const file = await t.backup.execute(new MakeBackupCommand({ ...NONE, secrets: true }, PASS));
    const opened = await new BackupOpener(t.reader, t.secrets, t.app.repos).open(file, PASS);
    expect(opened.secrets).toEqual({ webhooks: {}, env: { TOKEN: 't' } });
    expect(opened.here.projects).toEqual([]);
    expect(opened.items.map((i) => [i.key, i.kind])).toEqual([['env:TOKEN', 'same']]);
  });
});
