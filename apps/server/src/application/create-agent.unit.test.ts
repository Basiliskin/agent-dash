import { describe, expect, it } from 'vitest';
import { CreateAgentCommand, CreateAgentHandler } from './create-agent.js';
import { FakeAgentFolders, FakeTriggerLog, fakeApp } from './fakes.test.js';

const skill = { name: 'pdf-forms', files: [{ path: 'SKILL.md', bytes: new TextEncoder().encode('---\n---\n') }] };
const INPUT = {
  name: 'pdf-forms',
  role: 'Fills in forms.',
  tools: ['Read'],
  maxTurns: 60,
  timeLimitMinutes: 30,
  skill,
};

function setup() {
  const app = fakeApp();
  const folders = new FakeAgentFolders(app.agents);
  const log = new FakeTriggerLog();
  return { app, folders, log, handler: new CreateAgentHandler(app.agents, folders, log, app.cards) };
}

describe(CreateAgentHandler.name, () => {
  it('writes the new agent’s folder, then records agent.created', async () => {
    const t = setup();
    await t.handler.execute(new CreateAgentCommand(INPUT));
    expect(t.folders.made.map((a) => [a.name, a.settings.skills])).toEqual([['pdf-forms', ['pdf-forms']]]);
    expect(t.log.events).toEqual([
      expect.objectContaining({ type: 'agent.created', name: 'pdf-forms', skill: 'pdf-forms', files: ['SKILL.md'] }),
    ]);
    expect(t.app.agents.names).toContain('pdf-forms');
  });

  it('refuses the name of an agent there now, writing and recording nothing', async () => {
    const t = setup();
    await expect(t.handler.execute(new CreateAgentCommand({ ...INPUT, name: 'reviewer' }))).rejects.toThrow(
      'There is already an agent named reviewer',
    );
    expect(t.folders.made).toEqual([]);
    expect(t.log.events).toEqual([]);
  });
});
