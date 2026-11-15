import { BadRequestException } from '@nestjs/common';
import type { NewAttachment } from '../../application/ports.js';

/** What a file without a media type is taken to be. */
const ANY_FILE = 'application/octet-stream';

/**
 * Reads `attachments` from a request body: a list of files, each `{ number, name, mediaType, data }` with `data`
 * its contents in base64. None when the body has no list. The limits are the domain's to check.
 */
export function parseAttachments(body: unknown): NewAttachment[] {
  const list = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
  const attachments = list['attachments'];
  if (attachments === undefined) return [];
  if (!Array.isArray(attachments)) throw new BadRequestException('attachments must be a list of files');
  return attachments.map((item: unknown) => parseAttachment(item));
}

function parseAttachment(item: unknown): NewAttachment {
  const value = (typeof item === 'object' && item !== null ? item : {}) as Record<string, unknown>;
  const { number, name, mediaType = ANY_FILE, data } = value;
  if (typeof number !== 'number' || typeof name !== 'string' || typeof mediaType !== 'string') {
    throw new BadRequestException('Each attachment needs a number, a name and a media type');
  }
  if (typeof data !== 'string') throw new BadRequestException(`${name} needs its contents in base64`);
  return { number, name, mediaType: mediaType === '' ? ANY_FILE : mediaType, bytes: Buffer.from(data, 'base64') };
}
