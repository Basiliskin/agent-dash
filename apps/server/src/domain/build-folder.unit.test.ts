import { describe, expect, it } from 'vitest';
import { buildFolderCleaned, projectBusy } from './build-folder.js';
import { backlogCard, context, reviewCard, runningCard } from './fixtures.test.js';
import { createProject } from './project.js';

const inProject = <T extends { projectId?: string }>(card: T, projectId: string): T => ({ ...card, projectId });

describe('projectBusy', () => {
  it('is busy while a task of the project runs', () => {
    expect(projectBusy([inProject(runningCard(), 'p1')], 'p1')).toBe(true);
  });

  it('is not busy for cards waiting for the user or not started', () => {
    expect(projectBusy([inProject(reviewCard(), 'p1'), inProject(backlogCard(), 'p1')], 'p1')).toBe(false);
  });

  it("is not busy when only another project's task runs", () => {
    expect(projectBusy([inProject(runningCard(), 'p2')], 'p1')).toBe(false);
  });
});

describe('buildFolderCleaned', () => {
  const { project } = createProject({ name: 'rentbook', description: '', folder: '/code/rentbook' }, context());
  const cleaned = { toolchain: 'rust', folder: '/home/.cache/cargo-target', files: 12, bytes: 4096 };

  it('files what was deleted under the project, by the server, without changing it', () => {
    const change = buildFolderCleaned(project, 'c1', cleaned, context());
    expect(change.project).toBe(project);
    expect(change.event).toMatchObject({
      type: 'project.build_folder_cleaned',
      projectId: project.id,
      actor: { kind: 'server' },
      toolchain: 'rust',
      folder: '/home/.cache/cargo-target',
      cardId: 'c1',
      files: 12,
      bytes: 4096,
    });
    expect(change.event).not.toHaveProperty('error');
  });

  it('keeps why the cleanup stopped partway', () => {
    const change = buildFolderCleaned(project, 'c1', { ...cleaned, error: 'EACCES' }, context());
    expect(change.event).toMatchObject({ error: 'EACCES' });
  });

  it('refuses a record of nothing deleted', () => {
    expect(() => buildFolderCleaned(project, 'c1', { ...cleaned, files: 0 }, context())).toThrow(
      'No build was deleted',
    );
  });
});
