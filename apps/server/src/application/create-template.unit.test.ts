import { describe, expect, it } from 'vitest';
import { CreateTemplateCommand, CreateTemplateHandler } from './create-template.js';
import { FakeTriggerLog, fakeApp } from './fakes.test.js';

const INPUT = {
  name: 'investigate-build',
  summary: 'Investigate, then build: for a bug',
  tasks: [
    { agent: 'investigator', title: 'Investigate it', checkpoint: 'fresh' as const },
    { agent: 'builder', title: 'Build it' },
  ],
};

function setup() {
  const app = fakeApp();
  const log = new FakeTriggerLog();
  return { app, log, handler: new CreateTemplateHandler(app.templates, app.chains, log, app.cards) };
}

describe(CreateTemplateHandler.name, () => {
  it('writes the new template, then records template.saved', async () => {
    const t = setup();
    await t.handler.execute(new CreateTemplateCommand(INPUT));
    expect(await t.app.templates.template('investigate-build')).toEqual(INPUT);
    expect(t.log.events).toEqual([expect.objectContaining({ type: 'template.saved', ...INPUT })]);
  });

  it('refuses a taken name or an agent with no folder, writing and recording nothing', async () => {
    const t = setup();
    await expect(t.handler.execute(new CreateTemplateCommand({ ...INPUT, name: 'build' }))).rejects.toThrow(
      'There is already a template named build',
    );
    const ghost = { ...INPUT, tasks: [{ agent: 'ghost', title: 'Haunt' }] };
    await expect(t.handler.execute(new CreateTemplateCommand(ghost))).rejects.toThrow('ghost');
    expect(t.app.templates.templates.map((x) => x.name)).toEqual(['build']);
    expect(t.log.events).toEqual([]);
  });
});
