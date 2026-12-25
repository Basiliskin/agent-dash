import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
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
});
