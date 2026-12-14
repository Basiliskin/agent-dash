import { describe, expect, it } from 'vitest';
import { toolchainRows, toolchainsToSave, turnToolchain } from './toolchains';

const FILES = [
  { name: 'python-uv', description: 'Python with uv' },
  { name: 'rust' },
  { name: 'broken', problem: 'it is not JSON' },
];

describe('toolchainRows', () => {
  it('lists every file with a tick box, its description or problem, then each turned-on name whose file is gone', () => {
    expect(toolchainRows(FILES, ['rust', 'go'])).toEqual([
      { name: 'python-uv', kind: 'file', on: false, note: 'Python with uv' },
      { name: 'rust', kind: 'file', on: true },
      { name: 'broken', kind: 'file', on: false, note: 'it is not JSON', broken: true },
      { name: 'go', kind: 'gone', on: true, note: 'no longer in toolchains/' },
    ]);
  });
});

describe('toolchainsToSave and turnToolchain', () => {
  it('saves the toolchains turned on, dropping one whose file is gone', () => {
    const rows = turnToolchain(toolchainRows(FILES, ['rust', 'go']), 'python-uv', true);
    expect(toolchainsToSave(rows)).toEqual(['python-uv', 'rust']);
    expect(toolchainsToSave(turnToolchain(rows, 'go', false))).toEqual(['python-uv', 'rust']);
    expect(toolchainsToSave(turnToolchain(rows, 'rust', false))).toEqual(['python-uv']);
  });
});
