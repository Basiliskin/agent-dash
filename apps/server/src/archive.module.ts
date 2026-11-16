import type { Provider } from '@nestjs/common';
import { ArchiveCardHandler, DeleteCardHandler, RestoreCardHandler } from './application/archive-card.js';
import { GetArchiveHandler } from './application/card-queries.js';

/** Archiving, restoring and deleting Done cards, for BoardModule: the three commands and the Archive page's query. */
export function archiveProviders(): Provider[] {
  return [GetArchiveHandler, ArchiveCardHandler, RestoreCardHandler, DeleteCardHandler];
}
