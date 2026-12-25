import { describe, expect, it } from 'vitest';
import { fileRows, namesToSave, tickFile } from './file-picks';

const FILES = [
  { name: 'python-uv', description: 'Python with uv' },
  { name: 'rust' },
  { name: 'broken', problem: 'it is not JSON' },
];

describe('fileRows', () => {
  it('lists every file with a tick box, its description or problem, then each ticked name whose file is gone', () => {
    expect(fileRows('toolchains', FILES, ['rust', 'go'])).toEqual([
      { name: 'python-uv', kind: 'file', on: false, note: 'Python with uv' },
      { name: 'rust', kind: 'file', on: true },
      { name: 'broken', kind: 'file', on: false, note: 'it is not JSON', broken: true },
      { name: 'go', kind: 'gone', on: true, note: 'no longer in toolchains/' },
    ]);
    expect(fileRows('services', [], ['mysql'])).toEqual([
      { name: 'mysql', kind: 'gone', on: true, note: 'no longer in services/' },
    ]);
  });
});

describe('namesToSave and tickFile', () => {
  it('saves the files ticked, dropping one whose file is gone', () => {
    const rows = tickFile(fileRows('toolchains', FILES, ['rust', 'go']), 'python-uv', true);
    expect(namesToSave(rows)).toEqual(['python-uv', 'rust']);
    expect(namesToSave(tickFile(rows, 'go', false))).toEqual(['python-uv', 'rust']);
    expect(namesToSave(tickFile(rows, 'rust', false))).toEqual(['python-uv']);
  });
});
