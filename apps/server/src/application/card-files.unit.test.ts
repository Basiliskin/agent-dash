import { describe, expect, it } from 'vitest';
import { createCard } from '../domain/card.js';
import { ListCardFilesHandler, ListCardFilesQuery, ReadCardFileHandler, ReadCardFileQuery } from './card-files.js';
import { fakeApp } from './fakes.test.js';
import { WorkFileNotFoundError } from './ports.js';

function appWithCards() {
  const app = fakeApp();
  const tasks = [{ agent: 'builder', title: 'B' }];
  const general = app.cards.save(
    createCard({ title: 'G', goal: 'G', work: { kind: 'general' }, tasks }, app.cards.context()),
  );
  const repo = app.cards.save(
    createCard({ title: 'R', goal: 'G', work: { kind: 'repo', repoPath: '/r' }, tasks }, app.cards.context()),
  );
  app.folders.files.set(general.id, { 'REPORT.md': '# Answer', 'data/notes.txt': 'n' });
  return { app, general, repo };
}

describe(ListCardFilesHandler.name, () => {
  it('lists a general card’s files and refuses repo work, which has no folder', async () => {
    const { app, general, repo } = appWithCards();
    const list = new ListCardFilesHandler(app.cards, app.folders);
    expect(await list.execute(new ListCardFilesQuery(general.id))).toEqual([
      { path: 'REPORT.md', size: 8 },
      { path: 'data/notes.txt', size: 1 },
    ]);
    await expect(list.execute(new ListCardFilesQuery(repo.id))).rejects.toThrow('is repo work and has no folder');
  });
});

describe(ReadCardFileHandler.name, () => {
  it('reads one file of a general card’s folder, and refuses a path that names none', async () => {
    const { app, general, repo } = appWithCards();
    const read = new ReadCardFileHandler(app.cards, app.folders);
    expect(await read.execute(new ReadCardFileQuery(general.id, 'REPORT.md'))).toEqual({
      path: 'REPORT.md',
      size: 8,
      text: '# Answer',
    });
    await expect(read.execute(new ReadCardFileQuery(general.id, '../x'))).rejects.toThrow(WorkFileNotFoundError);
    await expect(read.execute(new ReadCardFileQuery(repo.id, 'REPORT.md'))).rejects.toThrow('has no folder');
  });
});
