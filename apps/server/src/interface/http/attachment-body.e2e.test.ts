import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { parseAttachments } from './attachment-body.js';

describe('parseAttachments', () => {
  it('decodes each file’s contents from base64, and takes a file without a type as any file', () => {
    const body = {
      attachments: [
        { number: 1, name: 'a.png', mediaType: 'image/png', data: Buffer.from('hi').toString('base64') },
        { number: 2, name: 'notes', data: '' },
      ],
    };
    expect(parseAttachments(body)).toEqual([
      { number: 1, name: 'a.png', mediaType: 'image/png', bytes: Buffer.from('hi') },
      { number: 2, name: 'notes', mediaType: 'application/octet-stream', bytes: Buffer.from('') },
    ]);
  });

  it('finds none in a body without a list, or no body at all', () => {
    expect(parseAttachments({ comment: 'x' })).toEqual([]);
    expect(parseAttachments(undefined)).toEqual([]);
  });

  it('refuses anything but a list of files with a number, a name and contents', () => {
    expect(() => parseAttachments({ attachments: {} })).toThrow(BadRequestException);
    expect(() => parseAttachments({ attachments: [null] })).toThrow('needs a number, a name and a media type');
    expect(() => parseAttachments({ attachments: [{ number: 1, name: 'a', mediaType: 3 }] })).toThrow('media type');
    expect(() => parseAttachments({ attachments: [{ number: 1, name: 'a' }] })).toThrow('a needs its contents');
  });
});
