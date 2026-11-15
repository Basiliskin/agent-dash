import { describe, expect, it } from 'vitest';
import {
  MAX_FILES,
  MAX_FILE_BYTES,
  admit,
  attachmentUrl,
  chipText,
  goalAttachments,
  insertPlaceholders,
  isImage,
  nextNumber,
  placeholder,
  removePlaceholder,
  toBase64,
} from './attachments';

const SHOT = { number: 1, name: 'shot.png', mediaType: 'image/png', size: 2048 };
const LOG = { number: 2, name: 'server.log', mediaType: 'text/plain', size: 245_760 };

describe('placeholder', () => {
  it('names a picture an image and anything else a file', () => {
    expect(placeholder(SHOT)).toBe('[image 1]');
    expect(placeholder(LOG)).toBe('[file 2]');
    expect(isImage('image/webp')).toBe(true);
    expect(isImage('application/pdf')).toBe(false);
  });
});

describe('nextNumber', () => {
  it('counts on from the highest number used, from 1 on a card with none', () => {
    expect(nextNumber([])).toBe(1);
    expect(nextNumber([SHOT, { number: 5 }, LOG])).toBe(6);
  });
});

describe('admit', () => {
  it('numbers the files it takes, and sends one of unknown type as any file', () => {
    const picked = [
      { name: 'image.png', size: 10, type: 'image/png' },
      { name: 'image.png', size: 10, type: 'image/png' },
      { name: 'notes', size: 3, type: '' },
    ];
    const { added, refused } = admit(picked, 0, 4);
    expect(added.map((a) => a.attachment)).toEqual([
      { number: 4, name: 'image.png', mediaType: 'image/png', size: 10 },
      { number: 5, name: 'image.png', mediaType: 'image/png', size: 10 },
      { number: 6, name: 'notes', mediaType: 'application/octet-stream', size: 3 },
    ]);
    // Two pasted pictures may share a name and size; each stays beside its own file.
    expect(added[1]?.file).toBe(picked[1]);
    expect(refused).toEqual([]);
  });

  it('refuses a file over 10 MB and any past 10 a message, keeping the rest', () => {
    const big = { name: 'movie.mov', size: MAX_FILE_BYTES + 1, type: 'video/quicktime' };
    const ok = { name: 'ok.txt', size: MAX_FILE_BYTES, type: 'text/plain' };
    const { added, refused } = admit([big, ok, { ...ok, name: 'late.txt' }], MAX_FILES - 1, 1);
    expect(added.map((a) => a.attachment.name)).toEqual(['ok.txt']);
    expect(refused).toEqual([
      'movie.mov is over 10 MB, not attached',
      'late.txt not attached: at most 10 files a message',
    ]);
  });
});

describe('insertPlaceholders', () => {
  it('puts the placeholders at the cursor with a space each side, and moves the cursor past them', () => {
    expect(insertPlaceholders('The button is off', 10, [SHOT, LOG])).toEqual({
      text: 'The button [image 1] [file 2] is off',
      cursor: 29,
    });
    expect(insertPlaceholders('See', 3, [SHOT])).toEqual({ text: 'See [image 1] ', cursor: 14 });
    expect(insertPlaceholders('', 0, [SHOT])).toEqual({ text: '[image 1] ', cursor: 10 });
  });

  it('changes nothing without files', () => {
    expect(insertPlaceholders('Text', 2, [])).toEqual({ text: 'Text', cursor: 2 });
  });
});

describe('removePlaceholder', () => {
  it('takes out every mention of the removed file, with the space after it', () => {
    expect(removePlaceholder('See [image 1] and [image 1]', SHOT)).toBe('See and ');
    expect(removePlaceholder('Keep [file 2]', SHOT)).toBe('Keep [file 2]');
  });
});

describe('chipText and attachmentUrl', () => {
  it('names the file with its size, and where the server hands it over', () => {
    expect(chipText(LOG)).toBe('server.log · 240.0 KB');
    expect(attachmentUrl('http://s', 'c1', LOG)).toBe('http://s/cards/c1/attachments/2');
  });
});

describe('goalAttachments', () => {
  it('keeps only the files that came with the goal', () => {
    expect(goalAttachments([SHOT, { ...LOG, taskId: 't1' }])).toEqual([SHOT]);
  });
});

describe('toBase64', () => {
  it('encodes small and large contents as the server decodes them', () => {
    expect(toBase64(new Uint8Array([104, 105]))).toBe('aGk=');
    const large = new Uint8Array(0x8000 * 2 + 5).fill(65);
    expect(Buffer.from(toBase64(large), 'base64')).toEqual(Buffer.from(large));
  });
});
