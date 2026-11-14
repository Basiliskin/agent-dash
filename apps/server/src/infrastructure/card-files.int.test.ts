import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readCardFiles } from './card-files.js';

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
