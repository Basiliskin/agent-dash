import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Attachment, CardId } from '@agent-board/events';
import { AttachmentFiles, type NewAttachment } from '../application/ports.js';
import { attachmentFileName } from '../domain/attachments.js';

/** A card's attachment folder: `<data folder>/attachments/<cardId>`, outside every worktree. */
export function attachmentFolder(dataDir: string, cardId: CardId): string {
  return join(dataDir, 'attachments', cardId);
}

/** Attachments kept under the data folder, one folder per card, each file read-only once written. */
export class DataDirAttachmentFiles extends AttachmentFiles {
  constructor(private readonly dataDir: string) {
    super();
  }

  folder(cardId: CardId): string {
    return attachmentFolder(this.dataDir, cardId);
  }

  async save(cardId: CardId, files: readonly NewAttachment[]): Promise<void> {
    const folder = this.folder(cardId);
    await mkdir(folder, { recursive: true });
    // `wx` refuses to replace a file already kept: an attachment never changes once sent.
    await Promise.all(
      files.map((file) => writeFile(join(folder, attachmentFileName(file)), file.bytes, { flag: 'wx', mode: 0o444 })),
    );
  }

  async read(cardId: CardId, attachment: Attachment): Promise<Uint8Array> {
    return readFile(join(this.folder(cardId), attachmentFileName(attachment)));
  }
}
