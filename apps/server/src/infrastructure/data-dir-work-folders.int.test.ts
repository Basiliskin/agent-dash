import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WorkFileNotFoundError } from '../application/ports.js';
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

describe(`${DataDirWorkFolders.name} files`, () => {
  async function folderWithFiles() {
    const folders = new DataDirWorkFolders(mkdtempSync(join(tmpdir(), 'work-')));
    const folder = await folders.create('c1');
    writeFileSync(join(folder, REPORT_FILE), '# Answer');
    mkdirSync(join(folder, 'data'));
    writeFileSync(join(folder, 'data', 'notes.txt'), 'hello');
    writeFileSync(join(folder, 'data', 'image.bin'), Buffer.from([1, 0, 2]));
    writeFileSync(join(folder, 'big.txt'), 'x'.repeat(1_000_001));
    const outside = join(mkdtempSync(join(tmpdir(), 'outside-')), 'secret.txt');
    writeFileSync(outside, 'secret');
    symlinkSync(outside, join(folder, 'link.txt'));
    return folders;
  }

  it('lists every file under the folder by its path inside it, in order, leaving links out', async () => {
    const folders = await folderWithFiles();
    expect(await folders.list('c1')).toEqual([
      { path: 'big.txt', size: 1_000_001 },
      { path: 'data/image.bin', size: 3 },
      { path: 'data/notes.txt', size: 5 },
      { path: 'REPORT.md', size: 8 },
    ]);
    expect(await folders.list('missing')).toEqual([]);
  });

  it('reads text, and says why it does not show binary or very large files', async () => {
    const folders = await folderWithFiles();
    expect(await folders.read('c1', 'data/notes.txt')).toEqual({ path: 'data/notes.txt', size: 5, text: 'hello' });
    expect(await folders.read('c1', 'data/image.bin')).toEqual({ path: 'data/image.bin', size: 3, unshown: 'binary' });
    expect(await folders.read('c1', 'big.txt')).toEqual({ path: 'big.txt', size: 1_000_001, unshown: 'too_large' });
  });

  it('refuses paths outside the folder, links out of it, folders and missing files', async () => {
    const folders = await folderWithFiles();
    const other = await folders.create('c2');
    writeFileSync(join(other, REPORT_FILE), 'other card');
    for (const path of ['../c2/REPORT.md', '../../etc/passwd', 'link.txt', 'data', 'none.txt']) {
      await expect(folders.read('c1', path)).rejects.toThrow(WorkFileNotFoundError);
    }
    await expect(folders.read('missing', 'REPORT.md')).rejects.toThrow(WorkFileNotFoundError);
  });
});
