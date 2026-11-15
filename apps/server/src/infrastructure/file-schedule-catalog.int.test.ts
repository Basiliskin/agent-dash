import { describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileScheduleCatalog } from './file-schedule-catalog.js';

function schedulesDir(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'schedules-'));
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
  return dir;
}

const card = { title: 'Check deps', goal: 'List outdated packages' };

describe(FileScheduleCatalog.name, () => {
  it('reads each schedule file in name order, with repo work on the board’s repo by default', async () => {
    const dir = schedulesDir({
      'weekly.json': JSON.stringify({ cron: '0 9 * * 1', ...card, template: 'build' }),
      'notes.json': JSON.stringify({ cron: '0 18 * * *', ...card, agent: 'investigator', work: 'general' }),
      'repo.json': JSON.stringify({ cron: '0 7 * * *', ...card, work: 'repo', project: 'shop' }),
      'README.md': 'not a schedule',
      'Bad Name.json': '{}',
    });
    expect(await new FileScheduleCatalog(dir, '/repo').list()).toEqual([
      {
        name: 'notes',
        schedule: {
          name: 'notes',
          cron: '0 18 * * *',
          card: { ...card, work: { kind: 'general' }, agent: 'investigator' },
        },
      },
      {
        name: 'repo',
        schedule: {
          name: 'repo',
          cron: '0 7 * * *',
          card: { ...card, work: { kind: 'repo', repoPath: '/repo' }, project: 'shop' },
        },
      },
      {
        name: 'weekly',
        schedule: {
          name: 'weekly',
          cron: '0 9 * * 1',
          card: { ...card, work: { kind: 'repo', repoPath: '/repo' }, template: 'build' },
        },
      },
    ]);
  });

  it('lists a file it cannot read with the reason, so the board can show it', async () => {
    const dir = schedulesDir({
      'a.json': '{ not json',
      'b.json': JSON.stringify({ ...card }),
      'c.json': JSON.stringify({ cron: '* * * * *', ...card, title: ' ' }),
      'd.json': JSON.stringify({ cron: '* * * * *', ...card, work: 'elsewhere' }),
      'e.json': JSON.stringify({ cron: '* * * * *', ...card, agent: 3 }),
      'f.json': 'null',
    });
    const files = await new FileScheduleCatalog(dir, '/repo').list();
    expect(files.map((f) => ('problem' in f ? f.problem : 'ok'))).toEqual([
      expect.stringMatching(/^schedules\/a\.json: /) as unknown,
      'schedules/b.json: needs "cron": a line of text',
      'schedules/c.json: needs "title": a line of text',
      'schedules/d.json: has "work" other than "repo" or "general"',
      'schedules/e.json: needs "agent": a line of text',
      'schedules/f.json: needs "cron": a line of text',
    ]);
  });

  it('lists nothing when the folder is missing', async () => {
    expect(await new FileScheduleCatalog('/no/such/folder', '/repo').list()).toEqual([]);
  });

  it('writes a schedule from the page as a person would, refusing fields the reader would, and deletes it', async () => {
    const dir = join(schedulesDir({}), 'schedules');
    const catalog = new FileScheduleCatalog(dir, '/repo');
    await catalog.save('notes', { cron: '0 18 * * *', ...card, work: 'general', agent: 'investigator' });
    expect(readFileSync(join(dir, 'notes.json'), 'utf8')).toBe(
      `${JSON.stringify({ cron: '0 18 * * *', ...card, agent: 'investigator', work: 'general' }, null, 2)}\n`,
    );
    expect((await catalog.list()).map((f) => f.name)).toEqual(['notes']);
    await expect(catalog.save('bad', { cron: ' ', ...card, work: 'repo' })).rejects.toThrow('needs "cron"');
    expect(existsSync(join(dir, 'bad.json'))).toBe(false);
    await catalog.remove('notes');
    expect(await catalog.list()).toEqual([]);
    await expect(catalog.remove('notes')).rejects.toThrow('ENOENT');
  });
});
