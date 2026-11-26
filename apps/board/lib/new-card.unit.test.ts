import { describe, expect, it } from 'vitest';
import { chainChoices, needsProject, newCardInput, WORK_CHOICES } from './new-card';

describe('chainChoices', () => {
  it('offers each template as a tile of its agents, stops starred, then each agent alone', () => {
    const templates = [
      {
        name: 'build',
        summary: 'Build, then review: for work that is already clear',
        tasks: [
          { agent: 'builder', title: 'Build', checkpoint: 'fresh' as const },
          { agent: 'reviewer', title: 'Review' },
        ],
      },
      { name: 'solo', summary: 'Just build', tasks: [{ agent: 'builder', title: 'Build' }] },
    ];
    const agents = [{ name: 'builder', summary: 'Builds', tools: [], web: false, maxTurns: 1, timeLimitMinutes: 1 }];
    expect(chainChoices(templates, agents)).toEqual({
      chains: [
        {
          value: 'template:build',
          name: 'build',
          agents: ['builder', 'reviewer'],
          chain: 'builder* → reviewer',
          when: 'for work that is already clear',
          summary: 'Build, then review: for work that is already clear',
        },
        {
          value: 'template:solo',
          name: 'solo',
          agents: ['builder'],
          chain: 'builder',
          when: 'Just build',
          summary: 'Just build',
        },
      ],
      agents: [{ value: 'agent:builder', name: 'builder', summary: 'Builds' }],
    });
  });
});

describe('newCardInput', () => {
  it('sends a template, an agent or a chain for this card only, whichever was composed, and none for no chain', () => {
    expect(newCardInput('T', 'G', { template: 'full' })).toEqual({ title: 'T', goal: 'G', template: 'full' });
    expect(newCardInput('T', 'G', { agent: 'builder' })).toEqual({ title: 'T', goal: 'G', agent: 'builder' });
    const tasks = [{ agent: 'builder', title: 'B' }];
    expect(newCardInput('T', 'G', { tasks })).toEqual({ title: 'T', goal: 'G', tasks });
    expect(newCardInput('T', 'G', {})).toEqual({ title: 'T', goal: 'G' });
  });

  it('sends Auto merge when ticked, for repo work only', () => {
    expect(newCardInput('T', 'G', {}, { autoMerge: true })).toEqual({ title: 'T', goal: 'G', autoMerge: true });
    expect(newCardInput('T', 'G', {}, { general: true, autoMerge: true })).toEqual({
      title: 'T',
      goal: 'G',
      work: 'general',
    });
  });

  it('sends the picked project, and none for an empty one', () => {
    expect(newCardInput('T', 'G', {}, { projectId: 'p1' })).toEqual({ title: 'T', goal: 'G', projectId: 'p1' });
    expect(newCardInput('T', 'G', {}, { general: true, projectId: '' })).toEqual({
      title: 'T',
      goal: 'G',
      work: 'general',
    });
  });

  it('asks for general work when chosen, and offers both kinds of work', () => {
    expect(newCardInput('T', 'G', { agent: 'planner' }, { general: true })).toEqual({
      title: 'T',
      goal: 'G',
      work: 'general',
      agent: 'planner',
    });
    expect(newCardInput('T', 'G', {}, { general: true })).toEqual({ title: 'T', goal: 'G', work: 'general' });
    expect(WORK_CHOICES.map((w) => w.label)).toEqual(['Repo', 'No repo']);
  });
});

describe('needsProject', () => {
  it('blocks repo work when there is no project to pick', () => {
    expect(needsProject(false, 0)).toBe(true);
    expect(needsProject(false, 1)).toBe(false);
  });

  it('lets general work through without a project', () => {
    expect(needsProject(true, 0)).toBe(false);
  });
});
