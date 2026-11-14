import { QueryHandler, type IQueryHandler } from '@nestjs/cqrs';
import type { CardId, WorkFileContentView, WorkFileView } from '@agent-board/events';
import { DomainError, type Card } from '../domain/card.js';
import { CardAccess } from './card-access.js';
import { WorkFolders } from './ports.js';

export class ListCardFilesQuery {
  constructor(readonly cardId: CardId) {}
}

/** The files in a general-work card's folder: its report and whatever else its tasks made or were given. */
@QueryHandler(ListCardFilesQuery)
export class ListCardFilesHandler implements IQueryHandler<ListCardFilesQuery, WorkFileView[]> {
  constructor(
    private readonly cards: CardAccess,
    private readonly folders: WorkFolders,
  ) {}

  async execute(query: ListCardFilesQuery): Promise<WorkFileView[]> {
    const card = await Promise.resolve(query.cardId).then((id) => this.cards.load(id));
    return this.folders.list(generalCard(card).id);
  }
}

export class ReadCardFileQuery {
  constructor(
    readonly cardId: CardId,
    readonly path: string,
  ) {}
}

/** One file of a general-work card's folder, for the card page to show. */
@QueryHandler(ReadCardFileQuery)
export class ReadCardFileHandler implements IQueryHandler<ReadCardFileQuery, WorkFileContentView> {
  constructor(
    private readonly cards: CardAccess,
    private readonly folders: WorkFolders,
  ) {}

  async execute(query: ReadCardFileQuery): Promise<WorkFileContentView> {
    const card = await Promise.resolve(query.cardId).then((id) => this.cards.load(id));
    return this.folders.read(generalCard(card).id, query.path);
  }
}

/** Only general work has a folder; repo work's files are on its branches. */
function generalCard(card: Card): Card {
  if (card.work.kind !== 'general') throw new DomainError(`Card ${card.id} is repo work and has no folder`);
  return card;
}
