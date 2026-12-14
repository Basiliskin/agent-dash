import type { CardId, ProjectId } from '@agent-board/events';
import { DomainError, SERVER, type Card, type EventContext } from './card.js';
import type { Project, ProjectChange } from './project.js';

/** What one cleanup of a shared build folder deleted, and why it stopped early when it did. */
export interface CleanedBuilds {
  readonly toolchain: string;
  readonly folder: string;
  readonly files: number;
  readonly bytes: number;
  readonly error?: string;
}

/**
 * Whether a task of the project is running now, so its build tool may be writing the shared build folder. A task
 * waiting for the user is not: it builds again only if it is sent back.
 */
export function projectBusy(cards: readonly Card[], projectId: ProjectId): boolean {
  return cards.some((c) => c.projectId === projectId && c.tasks.some((t) => t.status === 'running'));
}

/** The record of the project's builds the server deleted from a shared build folder after the card's worktrees went. */
export function buildFolderCleaned(
  project: Project,
  cardId: CardId,
  cleaned: CleanedBuilds,
  ctx: EventContext,
): ProjectChange {
  if (cleaned.files === 0) throw new DomainError('No build was deleted');
  return {
    project,
    event: {
      id: ctx.nextId(),
      type: 'project.build_folder_cleaned',
      at: ctx.at,
      projectId: project.id,
      actor: SERVER,
      toolchain: cleaned.toolchain,
      folder: cleaned.folder,
      cardId,
      files: cleaned.files,
      bytes: cleaned.bytes,
      ...(cleaned.error === undefined ? {} : { error: cleaned.error }),
    },
  };
}
