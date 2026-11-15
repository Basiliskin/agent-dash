import { Injectable } from '@nestjs/common';
import { QueryHandler, type IQueryHandler } from '@nestjs/cqrs';
import type { Attachment, CardId } from '@agent-board/events';
import { attach, attachmentLines } from '../domain/attachments.js';
import type { Change } from '../domain/card.js';
import { CardAccess } from './card-access.js';
import { AttachmentFiles, type NewAttachment } from './ports.js';

/** No attachment of the card has this number. */
export class AttachmentNotFoundError extends Error {
  override readonly name = 'AttachmentNotFoundError';
  constructor(cardId: CardId, attachmentNumber: number) {
    super(`Card ${cardId} has no attachment ${String(attachmentNumber)}`);
  }
}

/** A message's files: checked and added to its change, written to the card's folder, and listed for the agent. */
@Injectable()
export class Attachments {
  constructor(private readonly files: AttachmentFiles) {}

  /**
   * Adds the files to the change and writes them, before the change is saved, so a saved event never names a file
   * that is missing. Returns the change and the lines that list the files in the agent's next input.
   */
  async add(change: Change, files: readonly NewAttachment[]): Promise<{ change: Change; lines: string[] }> {
    const attached = attach(change, files.map(metadata));
    if (files.length > 0) await this.files.save(change.card.id, files);
    return { change: attached, lines: attachmentLines(files.map(metadata), this.files.folder(change.card.id)) };
  }

  /** One of the card's attachments with its contents. */
  async read(
    card: { id: CardId; attachments?: readonly Attachment[] },
    attachmentNumber: number,
  ): Promise<{ attachment: Attachment; bytes: Uint8Array }> {
    const attachment = card.attachments?.find((a) => a.number === attachmentNumber);
    if (!attachment) throw new AttachmentNotFoundError(card.id, attachmentNumber);
    return { attachment, bytes: await this.files.read(card.id, attachment) };
  }
}

function metadata(file: NewAttachment): Attachment {
  return { number: file.number, name: file.name, mediaType: file.mediaType, size: file.bytes.byteLength };
}

export class ReadAttachmentQuery {
  constructor(
    readonly cardId: CardId,
    readonly attachmentNumber: number,
  ) {}
}

/** One of a card's attachments, for the board to show as a picture or hand over as a download. */
@QueryHandler(ReadAttachmentQuery)
export class ReadAttachmentHandler implements IQueryHandler<
  ReadAttachmentQuery,
  { attachment: Attachment; bytes: Uint8Array }
> {
  constructor(
    private readonly cards: CardAccess,
    private readonly attachments: Attachments,
  ) {}

  async execute(query: ReadAttachmentQuery): Promise<{ attachment: Attachment; bytes: Uint8Array }> {
    const card = await Promise.resolve(query.cardId).then((id) => this.cards.load(id));
    return this.attachments.read(card, query.attachmentNumber);
  }
}
