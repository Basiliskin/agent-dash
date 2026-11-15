import type { Attachment, CardAttachment } from '@agent-board/events';
import { formatSize } from './card-files';

// Attachments: files the user adds to a goal, a send-back comment or answers. The server checks the same limits.

/** At most this many files go with one message. */
export const MAX_FILES = 10;

/** No file may be larger than this, in bytes: 10 MB. */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

/** A file as the server takes it with a message: its contents in base64. */
export interface AttachmentBody {
  readonly number: number;
  readonly name: string;
  readonly mediaType: string;
  readonly data: string;
}

/** A file as the browser hands it over, before it is sent. */
export interface PickedFile {
  readonly name: string;
  readonly size: number;
  /** Its media type; empty when the browser does not know it. */
  readonly type: string;
}

/** A picture's media type starts with "image/"; anything else is a file. */
export function isImage(mediaType: string): boolean {
  return mediaType.startsWith('image/');
}

/** How the text points at an attachment: `[image 3]` or `[file 4]`. */
export function placeholder(attachment: Pick<Attachment, 'number' | 'mediaType'>): string {
  return `[${isImage(attachment.mediaType) ? 'image' : 'file'} ${String(attachment.number)}]`;
}

/** The number the next file takes: one past every number the card and this message already use. */
export function nextNumber(used: readonly Pick<Attachment, 'number'>[]): number {
  return Math.max(0, ...used.map((a) => a.number)) + 1;
}

/**
 * Which of the picked files join a message that already holds `held`, each numbered from `start` and kept beside
 * the file it came from, and a note for each one refused: over 10 MB, or past 10 files. A file without a known type
 * is sent as any file.
 */
export function admit<F extends PickedFile>(
  picked: readonly F[],
  held: number,
  start: number,
): { added: { attachment: Attachment; file: F }[]; refused: string[] } {
  const added: { attachment: Attachment; file: F }[] = [];
  const refused: string[] = [];
  for (const file of picked) {
    if (file.size > MAX_FILE_BYTES) refused.push(`${file.name} is over 10 MB, not attached`);
    else if (held + added.length >= MAX_FILES) refused.push(`${file.name} not attached: at most 10 files a message`);
    else {
      const mediaType = file.type === '' ? 'application/octet-stream' : file.type;
      added.push({ attachment: { number: start + added.length, name: file.name, mediaType, size: file.size }, file });
    }
  }
  return { added, refused };
}

/** The text with the files' placeholders put in at the cursor, and where the cursor goes after them. */
export function insertPlaceholders(
  text: string,
  cursor: number,
  attachments: readonly Attachment[],
): { text: string; cursor: number } {
  if (attachments.length === 0) return { text, cursor };
  const before = text.slice(0, cursor);
  const after = text.slice(cursor);
  const lead = before === '' || /\s$/.test(before) ? '' : ' ';
  const trail = /^\s/.test(after) ? '' : ' ';
  const inserted = `${lead}${attachments.map(placeholder).join(' ')}${trail}`;
  return { text: `${before}${inserted}${after}`, cursor: cursor + inserted.length };
}

/** The text without a removed file's placeholder, or the space after it. */
export function removePlaceholder(text: string, attachment: Attachment): string {
  return text
    .split(`${placeholder(attachment)} `)
    .join('')
    .split(placeholder(attachment))
    .join('');
}

/** What a file's chip says: its name and size, as "server.log · 240.0 KB". */
export function chipText(attachment: Pick<Attachment, 'name' | 'size'>): string {
  return `${attachment.name} · ${formatSize(attachment.size)}`;
}

/** Where the server hands over one of the card's files. */
export function attachmentUrl(server: string, cardId: string, attachment: Pick<Attachment, 'number'>): string {
  return `${server}/cards/${cardId}/attachments/${String(attachment.number)}`;
}

/** The files that came with the goal, shown under it; those of send-backs and answers show in the trace. */
export function goalAttachments(attachments: readonly CardAttachment[]): CardAttachment[] {
  return attachments.filter((a) => a.taskId === undefined);
}

/** A file's contents in base64, as the server takes them. */
export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  // In chunks, since one huge argument list overflows the call stack.
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}
