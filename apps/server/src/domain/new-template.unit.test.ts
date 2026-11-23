import { describe, expect, it } from 'vitest';
import { TEMPLATE_NAME, chainSteps, newTemplate, templateSaved } from './new-template.js';

const tasks = [
  { agent: ' griller ', title: ' Question the goal ', checkpoint: 'fresh' as const },
  { agent: 'planner', title: 'Plan it' },
];

describe(chainSteps.name, () => {
  it('trims each task and keeps its checkpoint', () => {
    expect(chainSteps(tasks)).toEqual([
      { agent: 'griller', title: 'Question the goal', checkpoint: 'fresh' },
      { agent: 'planner', title: 'Plan it' },
    ]);
  });

  it('refuses an empty chain, a task with no agent or title, and a checkpoint at the end', () => {
    expect(() => chainSteps([])).toThrow('at least one task');
    expect(() => chainSteps([{ agent: ' ', title: 'T' }])).toThrow('needs an agent');
    expect(() => chainSteps([{ agent: 'builder', title: ' ' }])).toThrow('needs a title');
    expect(() => chainSteps([{ agent: 'builder', title: 'T', checkpoint: 'continue' }])).toThrow('last task');
  });
});

describe(newTemplate.name, () => {
  it('trims the name and summary and checks the chain', () => {
    expect(newTemplate({ name: ' grill-plan ', summary: ' Question, then plan ', tasks }, ['build'])).toEqual({
      name: 'grill-plan',
      summary: 'Question, then plan',
      tasks: chainSteps(tasks),
    });
  });

  it('refuses a name no file could have, a taken name, and an empty summary', () => {
    expect(TEMPLATE_NAME.test('grill-plan2')).toBe(true);
    expect(() => newTemplate({ name: 'Grill Plan', summary: 'S', tasks }, [])).toThrow('lowercase letters');
    expect(() => newTemplate({ name: 'build', summary: 'S', tasks }, ['build'])).toThrow('already a template');
    expect(() => newTemplate({ name: 'x', summary: ' ', tasks }, [])).toThrow('what it is for');
  });
});

describe(templateSaved.name, () => {
  it('records the template by the user', () => {
    const template = newTemplate({ name: 'grill-plan', summary: 'S', tasks }, []);
    expect(templateSaved(template, { at: 'now', nextId: () => 'e1' })).toEqual({
      id: 'e1',
      type: 'template.saved',
      at: 'now',
      name: 'grill-plan',
      actor: { kind: 'user' },
      summary: 'S',
      tasks: [
        { agent: 'griller', title: 'Question the goal', checkpoint: 'fresh' },
        { agent: 'planner', title: 'Plan it' },
      ],
    });
  });
});
