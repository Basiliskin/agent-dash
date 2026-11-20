import type { Provider } from '@nestjs/common';
import { ArchiveCardHandler, DeleteCardHandler, RestoreCardHandler } from './application/archive-card.js';
import { GetArchiveHandler } from './application/card-queries.js';
import { EditCardHandler } from './application/edit-card.js';

/**
 * Archiving, restoring and deleting cards, and editing a queued one, for BoardModule: those commands and the Archive
 * page's query.
 */
export function archiveProviders(): Provider[] {
  return [GetArchiveHandler, ArchiveCardHandler, RestoreCardHandler, DeleteCardHandler, EditCardHandler];
}
