import { describe, expect, it } from 'vitest';
import { parseHandoffNote } from './handoff-note.js';

describe('parseHandoffNote', () => {
  it('reads the four parts under markdown headings', () => {
    const text =
      'Work finished.\n\n## Done\nAdded X\nand Y\n\n## Found\nA bug\n## Left\nTests for Z\n## Risks\nNone known';
    expect(parseHandoffNote(text)).toEqual({
      ok: true,
      note: { done: 'Added X\nand Y', found: 'A bug', left: 'Tests for Z', risks: 'None known' },
    });
  });

  it('accepts bold headings and text on the heading line', () => {
    const text = '**Done:** X\n**Found** Y\nLeft: Z\n### Risks: W';
    expect(parseHandoffNote(text)).toEqual({ ok: true, note: { done: 'X', found: 'Y', left: 'Z', risks: 'W' } });
  });

  it('lists the parts that are missing or empty', () => {
    expect(parseHandoffNote('## Done\nX\n## Found\n\n## Risks\nY')).toEqual({ ok: false, missing: ['found', 'left'] });
  });

  it('treats text with no headings as all parts missing', () => {
    expect(parseHandoffNote('All good')).toEqual({ ok: false, missing: ['done', 'found', 'left', 'risks'] });
  });
});
