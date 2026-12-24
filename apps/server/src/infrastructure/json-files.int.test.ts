import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { asFields, descriptionOf, envTexts, isTextList, jsonFileNames, readJsonFiles, VARIABLE } from './json-files.js';

function folder(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'json-files-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
}

describe('jsonFileNames', () => {
  it('names a folder’s JSON files with plain names, sorted, and none for a missing folder', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'json-files-'));
    for (const file of ['rust.json', 'python-uv.json', 'notes.txt', 'Bad Name.json'])
      writeFileSync(join(dir, file), '');
    expect(await jsonFileNames(dir)).toEqual(['python-uv', 'rust']);
    expect(await jsonFileNames(join(dir, 'missing'))).toEqual([]);
  });
});

describe('readJsonFiles', () => {
  it('reads each plainly named file in order, giving the reason for one that cannot be used', async () => {
    const dir = folder({ 'b.json': '{"n":2}', 'a.json': '{', 'c.json': 'null', 'd.json': '{}', 'Bad Name.json': '{}' });
    const read = (name: string, { n }: Record<string, unknown>) => {
      if (typeof n !== 'number') throw new Error(`${name} needs "n"`);
      return { n };
    };
    expect(await readJsonFiles(dir, read)).toEqual([
      { name: 'a', problem: expect.stringContaining('it is not JSON') as string },
      { name: 'b', n: 2 },
      { name: 'c', problem: 'it must be an object' },
      { name: 'd', problem: 'd needs "n"' },
    ]);
    expect(await readJsonFiles('/no/such/folder', read)).toEqual([]);
  });
});

describe('the checks of a file’s fields', () => {
  it('take a description, an object, env texts, a list of text and a variable’s name, refusing anything else', () => {
    expect(descriptionOf({ description: 'x' })).toEqual({ description: 'x' });
    expect(descriptionOf({})).toEqual({});
    expect(() => descriptionOf({ description: 1 })).toThrow('"description" must be text');
    expect(asFields({ a: 1 }, 'x')).toEqual({ a: 1 });
    expect(() => asFields([], 'x')).toThrow('"x" must be an object');
    expect(envTexts({ A: 'b' })).toEqual([['A', 'b']]);
    expect(() => envTexts({ A: 1 })).toThrow('"env" must map each variable name to its text');
    expect([isTextList(['a']), isTextList([1]), isTextList('a')]).toEqual([true, false, false]);
    expect([VARIABLE.test('A_1'), VARIABLE.test('1A')]).toEqual([true, false]);
  });
});
