import { describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataDirWorkFolders } from './data-dir-work-folders.js';

describe(DataDirWorkFolders.name, () => {
  it('puts each card’s folder under the root and creates it, even twice', async () => {
    const root = join(mkdtempSync(join(tmpdir(), 'work-')), 'work');
    const folders = new DataDirWorkFolders(root);
    expect(folders.pathFor('c1')).toBe(join(root, 'c1'));
    expect(await folders.create('c1')).toBe(join(root, 'c1'));
    expect(await folders.create('c1')).toBe(join(root, 'c1'));
    expect(existsSync(join(root, 'c1'))).toBe(true);
  });
});
