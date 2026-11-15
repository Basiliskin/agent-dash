import { describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cardJson, readCardFiles, removeCardFile, writeCardFile } from './card-files.js';

function folder(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'card-files-'));
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
  return dir;
}

describe('readCardFiles', () => {
  it('reads each well-named JSON file in name order, and lists a file it cannot read with the reason', async () => {
    const dir = folder({
      'b.json': JSON.stringify({ title: 'T', goal: 'G', note: 'n' }),
      'a.json': JSON.stringify({ title: 'T' }),
      'Skip Me.json': '{}',
      'notes.txt': 'x',
    });
    const files = await readCardFiles(dir, 'things', '/repo', (name, fields) => ({
      name,
      note: fields.text('note'),
      card: fields.card(),
    }));
    expect(files).toEqual([
      { name: 'a', problem: 'things/a.json: needs "note": a line of text' },
      {
        name: 'b',
        item: { name: 'b', note: 'n', card: { title: 'T', goal: 'G', work: { kind: 'repo', repoPath: '/repo' } } },
      },
    ]);
  });

  it('lists nothing for a missing folder', async () => {
    expect(await readCardFiles('/no/such/folder', 'things', '/repo', () => 1)).toEqual([]);
  });
});

describe('writeCardFile and removeCardFile', () => {
  it('write the file only once the check passes, and refuse a name that could leave the folder', async () => {
    const dir = join(folder({}), 'made');
    const card = cardJson({ title: 'T', goal: 'G', work: 'repo', agent: 'builder' });
    await writeCardFile(dir, 'a', card, (fields) => fields.card());
    expect(JSON.parse(readFileSync(join(dir, 'a.json'), 'utf8'))).toEqual({ title: 'T', goal: 'G', agent: 'builder' });
    await expect(writeCardFile(dir, 'b', { title: 'T' }, (fields) => fields.card())).rejects.toThrow('needs "goal"');
    expect(existsSync(join(dir, 'b.json'))).toBe(false);
    await expect(writeCardFile(dir, '../c', card, () => undefined)).rejects.toThrow('cannot be a file name');
    await removeCardFile(dir, 'a');
    expect(existsSync(join(dir, 'a.json'))).toBe(false);
  });
});

describe('cardJson', () => {
  it('leaves repo work, the default, out of the file, and keeps general work', () => {
    expect(cardJson({ title: 'T', goal: 'G', work: 'repo' })).toEqual({ title: 'T', goal: 'G' });
    expect(cardJson({ title: 'T', goal: 'G', work: 'general', project: 'p' })).toEqual({
      title: 'T',
      goal: 'G',
      project: 'p',
      work: 'general',
    });
  });
});
