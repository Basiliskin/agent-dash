import { describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataDirWorkFolders, REPORT_FILE } from './data-dir-work-folders.js';

describe(DataDirWorkFolders.name, () => {
  it('puts each card’s folder under the root and creates it, even twice', async () => {
    const root = join(mkdtempSync(join(tmpdir(), 'work-')), 'work');
    const folders = new DataDirWorkFolders(root);
    expect(folders.pathFor('c1')).toBe(join(root, 'c1'));
    expect(await folders.create('c1')).toBe(join(root, 'c1'));
    expect(await folders.create('c1')).toBe(join(root, 'c1'));
    expect(existsSync(join(root, 'c1'))).toBe(true);
  });

  it('finds a report only when REPORT.md has something in it', async () => {
    const folders = new DataDirWorkFolders(mkdtempSync(join(tmpdir(), 'work-')));
    const folder = await folders.create('c1');
    expect(await folders.hasReport('c1')).toBe(false);
    writeFileSync(join(folder, REPORT_FILE), '  \n');
    expect(await folders.hasReport('c1')).toBe(false);
    writeFileSync(join(folder, REPORT_FILE), '# Answer');
    expect(await folders.hasReport('c1')).toBe(true);
    expect(await folders.hasReport('missing')).toBe(false);
  });
});
