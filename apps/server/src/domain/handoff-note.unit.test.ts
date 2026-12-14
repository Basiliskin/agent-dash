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

  it('reads up to three suggested replies after the four parts, leaving out lines that are not one', () => {
    const text = [
      '## Done\nX\n## Found\nY\n## Left\nZ\n## Risks\nW',
      '## Replies',
      '- send back: Cap the retries at 5',
      'Some words that are not a reply',
      '1. **Approve:** Fine as is',
      '* Pass: Go with version B',
      '- stop:   ',
      '- Stop: Not what I wanted',
      '- approve: One too many',
    ].join('\n');
    expect(parseHandoffNote(text)).toEqual({
      ok: true,
      note: {
        ...{ done: 'X', found: 'Y', left: 'Z', risks: 'W' },
        replies: [
          { action: 'send_back', text: 'Cap the retries at 5' },
          { action: 'approve', text: 'Fine as is' },
          { action: 'approve', text: 'Go with version B' },
        ],
      },
    });
  });

  it('leaves replies out of the note when none can be read, and never needs them', () => {
    const note = { done: 'X', found: 'Y', left: 'Z', risks: 'W' };
    expect(parseHandoffNote('## Done\nX\n## Found\nY\n## Left\nZ\n## Risks\nW\n## Replies\nnone')).toEqual({
      ok: true,
      note,
    });
    expect(parseHandoffNote('## Done\nX\n## Replies\n- approve: ok')).toEqual({
      ok: false,
      missing: ['found', 'left', 'risks'],
    });
  });

  it('starts the replies only on a heading alone on its line', () => {
    const parts = '## Done\nX\n## Found\nY\n## Left\nZ\n## Risks\nW';
    for (const heading of [
      '## Replies',
      '### **Replies:**',
      '**Replies**',
      '**Replies:**',
      'Replies:',
      '  replies :',
    ]) {
      expect(parseHandoffNote(`${parts}\n${heading}\n- approve: ok`)).toEqual({
        ok: true,
        note: { done: 'X', found: 'Y', left: 'Z', risks: 'W', replies: [{ action: 'approve', text: 'ok' }] },
      });
    }
  });

  it('keeps a sentence that starts with "Replies" in its part', () => {
    const done = 'Built the panel.\nReplies now show on tiles.\nAlso fixed the bar.';
    expect(parseHandoffNote(`## Done\n${done}\n## Found\nY\n## Left\nZ\n## Risks\nW`)).toEqual({
      ok: true,
      note: { done, found: 'Y', left: 'Z', risks: 'W' },
    });
    expect(
      parseHandoffNote('## Done\nX\n## Found\nY\n## Left\nZ\n## Risks\nReplies may be long.\nUndo is short.'),
    ).toEqual({
      ok: true,
      note: { done: 'X', found: 'Y', left: 'Z', risks: 'Replies may be long.\nUndo is short.' },
    });
  });

  it('lists the parts that are missing or empty', () => {
    expect(parseHandoffNote('## Done\nX\n## Found\n\n## Risks\nY')).toEqual({ ok: false, missing: ['found', 'left'] });
  });

  it('treats text with no headings as all parts missing', () => {
    expect(parseHandoffNote('All good')).toEqual({ ok: false, missing: ['done', 'found', 'left', 'risks'] });
  });

  it('reads blocking findings as list items, each with the lines under it, before or after the replies', () => {
    const text = [
      '## Done\nX\n## Found\nY\n## Left\nZ\n## Risks\nW',
      '## Blocking',
      'Two problems:',
      '1. DELETE /cards/:id skips the owner check',
      '   Proof: curl returned 204 for another card',
      '2) **Events** are not written',
      '',
      '**Replies**',
      '- send back: Fix both',
    ].join('\n');
    expect(parseHandoffNote(text)).toEqual({
      ok: true,
      note: {
        ...{ done: 'X', found: 'Y', left: 'Z', risks: 'W' },
        replies: [{ action: 'send_back', text: 'Fix both' }],
        blocking: [
          'DELETE /cards/:id skips the owner check\n   Proof: curl returned 204 for another card',
          '**Events** are not written',
        ],
      },
    });
  });

  it('leaves blocking out when its section holds no item, and keeps a sentence starting with "Blocking" in its part', () => {
    const parts = '## Done\nX\n## Found\nBlocking calls are gone.\n## Left\nZ\n## Risks\nW';
    expect(parseHandoffNote(`${parts}\nBlocking:\nnone\n- \n`)).toEqual({
      ok: true,
      note: { done: 'X', found: 'Blocking calls are gone.', left: 'Z', risks: 'W' },
    });
    expect(parseHandoffNote(`${parts}\n### **Blocking:**\n* one`)).toMatchObject({ note: { blocking: ['one'] } });
  });

  it('keeps a list nested under a finding, such as its proof, with that finding', () => {
    const parts = '## Done\nX\n## Found\nY\n## Left\nZ\n## Risks\nW';
    const blocking =
      '## Blocking\n1. Wrong cent\n   - **Proof:** run it\n     ```\n     - not an item\n     ```\n   - **Fix:** use integers\n2. Overflow';
    const parsed = parseHandoffNote(`${parts}\n${blocking}`);
    expect(parsed).toMatchObject({ note: { blocking: [expect.stringContaining('Wrong cent'), 'Overflow'] } });
    expect(parsed.ok && parsed.note.blocking?.[0]).toContain('**Fix:** use integers');
  });

  it('reads a strict review’s notes beside its blocking findings, and leaves an empty notes section out', () => {
    const parts = '## Done\nX\n## Found\nY\n## Left\nZ\n## Risks\nW';
    expect(parseHandoffNote(`${parts}\n## Blocking\n1. A bug\n## Notes\n1. A weak name\n2. A slow loop`)).toMatchObject(
      {
        note: { blocking: ['A bug'], notes: ['A weak name', 'A slow loop'] },
      },
    );
    expect(parseHandoffNote(`${parts}\n## Notes\nnone`)).toEqual({
      ok: true,
      note: { done: 'X', found: 'Y', left: 'Z', risks: 'W' },
    });
  });
});
