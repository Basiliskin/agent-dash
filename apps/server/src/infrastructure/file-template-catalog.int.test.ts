import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { UnknownTemplateError } from '../application/ports.js';
import { FileTemplateCatalog } from './file-template-catalog.js';

function templatesDir(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'templates-'));
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
  return dir;
}

const BUILD = JSON.stringify({
  summary: 'Build, then review',
  tasks: [
    { agent: 'builder', title: 'Build it', extra: 'ignored' },
    { agent: 'reviewer', title: 'Review it' },
  ],
});

describe(FileTemplateCatalog.name, () => {
  it('reads a template’s summary and tasks, in order', async () => {
    expect(await new FileTemplateCatalog(templatesDir({ 'build.json': BUILD })).template('build')).toEqual({
      name: 'build',
      summary: 'Build, then review',
      tasks: [
        { agent: 'builder', title: 'Build it' },
        { agent: 'reviewer', title: 'Review it' },
      ],
    });
  });

  it('reads a checkpoint, starting the next task fresh unless it says to continue', async () => {
    const steps = [
      { agent: 'prototyper', title: 'Prototype', checkpoint: true },
      { agent: 'planner', title: 'Plan', checkpoint: true, then: 'continue' },
      { agent: 'builder', title: 'Build', checkpoint: false },
    ];
    const dir = templatesDir({ 'p.json': JSON.stringify({ summary: 's', tasks: steps }) });
    expect((await new FileTemplateCatalog(dir).template('p')).tasks).toEqual([
      { agent: 'prototyper', title: 'Prototype', checkpoint: 'fresh' },
      { agent: 'planner', title: 'Plan', checkpoint: 'continue' },
      { agent: 'builder', title: 'Build' },
    ]);
  });

  it('reads whether the template sets up its project, only when it says true', async () => {
    const tasks = [{ agent: 'reviewer', title: 'Review' }];
    const dir = templatesDir({
      'setup.json': JSON.stringify({ summary: 's', tasks, setsUpProject: true }),
      'plain.json': JSON.stringify({ summary: 's', tasks, setsUpProject: false }),
    });
    expect((await new FileTemplateCatalog(dir).template('setup')).setsUpProject).toBe(true);
    expect(await new FileTemplateCatalog(dir).template('plain')).not.toHaveProperty('setsUpProject');
  });

  it('lists every template file by name, skipping other files', async () => {
    const catalog = new FileTemplateCatalog(templatesDir({ 'b.json': BUILD, 'a.json': BUILD, 'notes.md': 'x' }));
    expect((await catalog.list()).map((t) => t.name)).toEqual(['a', 'b']);
  });

  it('lists nothing when the folder is missing', async () => {
    expect(await new FileTemplateCatalog('/no/such/dir').list()).toEqual([]);
  });

  it('refuses a missing template and a name that is not a file name', async () => {
    const catalog = new FileTemplateCatalog(templatesDir({}));
    await expect(catalog.template('full')).rejects.toBeInstanceOf(UnknownTemplateError);
    await expect(catalog.template('../agents')).rejects.toBeInstanceOf(UnknownTemplateError);
  });

  it('passes on errors other than a missing file', async () => {
    const dir = templatesDir({});
    writeFileSync(join(dir, 'file'), '');
    await expect(new FileTemplateCatalog(join(dir, 'file')).template('t')).rejects.toThrow('ENOTDIR');
  });

  it.each([
    ['null', 'needs "summary"'],
    [JSON.stringify({ summary: 'x' }), 'needs "tasks"'],
    [JSON.stringify({ summary: 'x', tasks: [] }), 'needs "tasks"'],
    [JSON.stringify({ summary: 'x', tasks: [{ agent: 'builder' }] }), 'needs "tasks"'],
    [JSON.stringify({ summary: 'x', tasks: ['builder'] }), 'needs "tasks"'],
    [JSON.stringify({ summary: 'x', tasks: [{ agent: 'a', title: 't', checkpoint: 'yes' }] }), '"checkpoint" is true'],
    [JSON.stringify({ summary: 'x', tasks: [{ agent: 'a', title: 't', then: 'continue' }] }), '"then" is'],
    [JSON.stringify({ summary: 'x', tasks: [{ agent: 'a', title: 't' }], setsUpProject: 'yes' }), '"setsUpProject" is'],
    [JSON.stringify({ summary: 'x', tasks: [{ agent: 'a', title: 't', checkpoint: true, then: 'x' }] }), '"then" is'],
  ])('refuses a template file holding %s', async (content, message) => {
    await expect(new FileTemplateCatalog(templatesDir({ 't.json': content })).template('t')).rejects.toThrow(message);
  });

  it('writes a new template as a person would, and reads it back the same', async () => {
    const dir = join(templatesDir({}), 'templates');
    const catalog = new FileTemplateCatalog(dir);
    const template = {
      name: 'grill-plan',
      summary: 'Question, then plan',
      tasks: [
        { agent: 'griller', title: 'Question the goal', checkpoint: 'fresh' as const },
        { agent: 'planner', title: 'Plan it', checkpoint: 'continue' as const },
        { agent: 'builder', title: 'Build it' },
      ],
    };
    await catalog.create(template);
    expect(await catalog.template('grill-plan')).toEqual(template);
    expect(readFileSync(join(dir, 'grill-plan.json'), 'utf8')).toBe(
      `${JSON.stringify(
        {
          summary: 'Question, then plan',
          tasks: [
            { agent: 'griller', title: 'Question the goal', checkpoint: true },
            { agent: 'planner', title: 'Plan it', checkpoint: true, then: 'continue' },
            { agent: 'builder', title: 'Build it' },
          ],
        },
        null,
        2,
      )}\n`,
    );
  });

  it('never writes over a template, a name that is not a file name, or a file the reader would refuse', async () => {
    const dir = templatesDir({ 'build.json': BUILD });
    const catalog = new FileTemplateCatalog(dir);
    const tasks = [{ agent: 'builder', title: 'B' }];
    await expect(catalog.create({ name: 'build', summary: 'new', tasks })).rejects.toThrow('EEXIST');
    expect(readFileSync(join(dir, 'build.json'), 'utf8')).toBe(BUILD);
    await expect(catalog.create({ name: '../x', summary: 's', tasks })).rejects.toBeInstanceOf(UnknownTemplateError);
    await expect(catalog.create({ name: 'empty', summary: 's', tasks: [] })).rejects.toThrow('needs "tasks"');
  });
});
