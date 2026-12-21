import { describe, expect, it } from 'vitest';
import type { Card } from '../domain/card.js';
import { checkpointCard, finished, generalRunningCard } from '../domain/fixtures.test.js';
import { fakeApp } from './fakes.test.js';
import { BranchFiles, ReadTaskFileHandler, ReadTaskFileQuery, TaskFileNotFoundError } from './task-files.js';

/** Files by `<repo>:<branch>:<path>`, remembering each read. */
class FakeBranchFiles extends BranchFiles {
  readonly files = new Map<string, string>();
  readonly reads: string[] = [];
  read(repoPath: string, branch: string, path: string): Promise<Uint8Array | undefined> {
    const key = `${repoPath}:${branch}:${path}`;
    this.reads.push(key);
    const text = this.files.get(key);
    return Promise.resolve(text === undefined ? undefined : new TextEncoder().encode(text));
  }
}

function setup(card: Card) {
  const app = fakeApp();
  app.store.save({ card, events: [] });
  const files = new FakeBranchFiles();
  return { files, read: new ReadTaskFileHandler(app.cards, files) };
}

const firstTask = (card: Card) => card.tasks[0]?.id ?? '';

describe(ReadTaskFileHandler.name, () => {
  it('reads a file from the task’s branch, served as what its extension says', async () => {
    const card = checkpointCard();
    const { files, read } = setup(card);
    files.files.set('/repo:task/t:apps/x/demo.html', '<p>hi</p>');
    const file = await read.execute(new ReadTaskFileQuery(card.id, firstTask(card), './apps/x/demo.html'));
    expect(file.mediaType).toBe('text/html; charset=utf-8');
    expect(new TextDecoder().decode(file.bytes)).toBe('<p>hi</p>');
  });

  it('is not found when the file is not on the branch, or the path leaves it, without reading it', async () => {
    const card = checkpointCard();
    const { files, read } = setup(card);
    await expect(read.execute(new ReadTaskFileQuery(card.id, firstTask(card), 'gone.css'))).rejects.toThrow(
      TaskFileNotFoundError,
    );
    await expect(read.execute(new ReadTaskFileQuery(card.id, firstTask(card), '../x.css'))).rejects.toThrow(
      "No file ../x.css on the task's branch",
    );
    expect(files.reads).toEqual(['/repo:task/t:gone.css']);
  });

  it('is not found for a task the card does not have, a task with no branch, or general work', async () => {
    const card = checkpointCard();
    const pending = card.tasks[1]?.id ?? '';
    const { read } = setup(card);
    await expect(read.execute(new ReadTaskFileQuery(card.id, 'nope', 'a.html'))).rejects.toThrow(TaskFileNotFoundError);
    await expect(read.execute(new ReadTaskFileQuery(card.id, pending, 'a.html'))).rejects.toThrow(
      TaskFileNotFoundError,
    );
    const general = finished(generalRunningCard());
    const other = setup(general);
    await expect(other.read.execute(new ReadTaskFileQuery(general.id, firstTask(general), 'a.html'))).rejects.toThrow(
      TaskFileNotFoundError,
    );
  });
});
