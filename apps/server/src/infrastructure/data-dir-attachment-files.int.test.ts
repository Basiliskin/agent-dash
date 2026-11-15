import { mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DataDirAttachmentFiles, attachmentFolder } from './data-dir-attachment-files.js';

const SHOT = { number: 1, name: 'shot.png', mediaType: 'image/png' };

function files() {
  const dataDir = mkdtempSync(join(tmpdir(), 'board-attachments-'));
  return { dataDir, store: new DataDirAttachmentFiles(dataDir) };
}

describe(DataDirAttachmentFiles.name, () => {
  it('keeps each card’s files in its own folder under the data folder, read-only, and reads them back', async () => {
    const { dataDir, store } = files();
    const bytes = new Uint8Array([137, 80, 78, 71]);
    await store.save('c1', [{ ...SHOT, bytes }]);
    expect(store.folder('c1')).toBe(join(dataDir, 'attachments', 'c1'));
    expect(attachmentFolder(dataDir, 'c1')).toBe(store.folder('c1'));
    expect(new Uint8Array(await store.read('c1', { ...SHOT, size: 4 }))).toEqual(bytes);
    expect(statSync(join(store.folder('c1'), '1-shot.png')).mode & 0o222).toBe(0);
  });

  it('never replaces a file it already keeps', async () => {
    const { store } = files();
    await store.save('c1', [{ ...SHOT, bytes: new Uint8Array([1]) }]);
    await expect(store.save('c1', [{ ...SHOT, bytes: new Uint8Array([2]) }])).rejects.toThrow('EEXIST');
    expect(new Uint8Array(await store.read('c1', { ...SHOT, size: 1 }))).toEqual(new Uint8Array([1]));
  });

  it('fails to read a file it does not keep', async () => {
    const { store } = files();
    await expect(store.read('c1', { ...SHOT, size: 1 })).rejects.toThrow('ENOENT');
  });
});
