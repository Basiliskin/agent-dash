import { describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileRoutineCatalog } from './file-routine-catalog.js';

describe(FileRoutineCatalog.name, () => {
  it('lists each routine file by name, or why it cannot be used, read afresh', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'routines-'));
    const catalog = new FileRoutineCatalog(dir);
    expect(await catalog.list()).toEqual([]);
    writeFileSync(join(dir, 'b.json'), JSON.stringify({ cron: '0 9 * * *', title: 'B', instructions: 'Reviews' }));
    writeFileSync(join(dir, 'a.json'), '{');
    writeFileSync(join(dir, 'c.json'), JSON.stringify({ title: 'C' }));
    expect(await catalog.list()).toMatchObject([
      { name: 'a', problem: expect.stringContaining('it is not JSON') as unknown },
      { name: 'b', routine: { name: 'b', title: 'B', model: 'sonnet', costLimitUsd: 1 } },
      { name: 'c', problem: 'it needs "cron": text' },
    ]);
    expect(await new FileRoutineCatalog(join(dir, 'none')).list()).toEqual([]);
  });

  it('writes a file its own reader takes, as a person would, and deletes it', async () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'routines-')), 'new');
    const catalog = new FileRoutineCatalog(dir);
    const settings = { title: 'A', cron: '0 9 * * *', instructions: 'Reviews', model: 'haiku', costLimitUsd: 2 };
    const routine = { name: 'a', ...settings };
    expect(await catalog.create(routine)).toBe(true);
    expect(readFileSync(join(dir, 'a.json'), 'utf8')).toBe(`${JSON.stringify(settings, null, 2)}\n`);
    expect(await catalog.list()).toEqual([{ name: 'a', routine }]);
    await catalog.save({ ...routine, title: 'B' });
    expect(await catalog.list()).toMatchObject([{ routine: { title: 'B' } }]);
    await catalog.remove('a');
    expect(existsSync(join(dir, 'a.json'))).toBe(false);
    await expect(catalog.create({ ...routine, name: '../a' })).rejects.toThrow('A name needs');
    await expect(catalog.save({ ...routine, name: '../a' })).rejects.toThrow('A name needs');
    await expect(catalog.remove('../a')).rejects.toThrow('A name needs');
  });

  it('makes a new file once, and leaves the one there alone', async () => {
    const catalog = new FileRoutineCatalog(mkdtempSync(join(tmpdir(), 'routines-')));
    const twin = { name: 'twin', cron: '0 9 * * *', instructions: 'Reviews', model: 'haiku', costLimitUsd: 2 };
    const titles = ['T1', 'T2', 'T3'];
    const made = await Promise.all(titles.map((title) => catalog.create({ ...twin, title })));
    expect(made.filter(Boolean)).toHaveLength(1);
    expect(await catalog.list()).toMatchObject([{ name: 'twin', routine: { title: titles[made.indexOf(true)] } }]);
  });
});
