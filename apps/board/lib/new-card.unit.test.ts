import { describe, expect, it } from 'vitest';
import { chainChoices, newCardInput } from './new-card';

describe('chainChoices', () => {
  it('offers each template as its chain, then each agent alone', () => {
    const templates = [
      {
        name: 'build',
        summary: 'Build, then review',
        tasks: [
          { agent: 'builder', title: 'Build' },
          { agent: 'reviewer', title: 'Review' },
        ],
      },
    ];
    const agents = [{ name: 'builder', summary: 'Builds', tools: [], web: false, maxTurns: 1, timeLimitMinutes: 1 }];
    expect(chainChoices(templates, agents)).toEqual([
      { value: 'template:build', label: 'build: builder → reviewer', hint: 'Build, then review' },
      { value: 'agent:builder', label: 'builder alone', hint: 'Builds' },
    ]);
  });
});

describe('newCardInput', () => {
  it('sends a template or an agent, whichever was chosen, and neither for no choice', () => {
    expect(newCardInput('T', 'G', 'template:full')).toEqual({ title: 'T', goal: 'G', template: 'full' });
    expect(newCardInput('T', 'G', 'agent:builder')).toEqual({ title: 'T', goal: 'G', agent: 'builder' });
    expect(newCardInput('T', 'G', '')).toEqual({ title: 'T', goal: 'G' });
  });
});
