import { QueryHandler, type IQueryHandler } from '@nestjs/cqrs';
import type { CardId, TaskId } from '@agent-board/events';
import { branchPath, prototypeMediaType } from '../domain/prototype.js';
import { CardAccess } from './card-access.js';

/** Files as one of a repo's branches holds them: what a task committed, read without a checkout. */
export abstract class BranchFiles {
  /** The file at `path` from the branch's root, or nothing when the branch or the file is gone. */
  abstract read(repoPath: string, branch: string, path: string): Promise<Uint8Array | undefined>;
}

/** The task, its branch or the file on it is gone, or the path leaves the branch. */
export class TaskFileNotFoundError extends Error {
  override readonly name = 'TaskFileNotFoundError';
  constructor(path: string) {
    super(`No file ${path} on the task's branch`);
  }
}

export class ReadTaskFileQuery {
  constructor(
    readonly cardId: CardId,
    readonly taskId: TaskId,
    readonly path: string,
  ) {}
}

/** A file of a task's branch with what it is served as. */
export interface TaskFile {
  readonly mediaType: string;
  readonly bytes: Uint8Array;
}

/**
 * One file as a repo task's branch holds it, for the board to open a prototype the task built, with the styles and
 * scripts it links. It reads what was committed, so it works after the card is done and its worktree removed, for as
 * long as the branch is kept. General work has no branch.
 */
@QueryHandler(ReadTaskFileQuery)
export class ReadTaskFileHandler implements IQueryHandler<ReadTaskFileQuery, TaskFile> {
  constructor(
    private readonly cards: CardAccess,
    private readonly files: BranchFiles,
  ) {}

  async execute(query: ReadTaskFileQuery): Promise<TaskFile> {
    const card = this.cards.shown(query.cardId);
    const task = card.tasks.find((t) => t.id === query.taskId);
    const path = branchPath(query.path);
    if (card.work.kind !== 'repo' || task?.branch === undefined || path === undefined) {
      throw new TaskFileNotFoundError(query.path);
    }
    const bytes = await this.files.read(card.work.repoPath, task.branch, path);
    if (bytes === undefined) throw new TaskFileNotFoundError(query.path);
    return { mediaType: prototypeMediaType(path), bytes };
  }
}
