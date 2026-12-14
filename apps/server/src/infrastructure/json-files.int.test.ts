import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { jsonFileNames } from './json-files.js';

describe('jsonFileNames', () => {
  it('names a folder’s JSON files with plain names, sorted, and none for a missing folder', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'json-files-'));
    for (const file of ['rust.json', 'python-uv.json', 'notes.txt', 'Bad Name.json'])
      writeFileSync(join(dir, file), '');
    expect(await jsonFileNames(dir)).toEqual(['python-uv', 'rust']);
    expect(await jsonFileNames(join(dir, 'missing'))).toEqual([]);
  });
});
