import { describe, expect, it } from 'vitest';
import type { TaskView, TemplateView } from '@agent-board/events';
import {
  chainChanged,
  chainDraft,
  chainEditRefusal,
  chainProblem,
  editedChain,
  firstFree,
  insertStep,
  isWaiting,
  moveStep,
  removeAt,
  swapAgent,
  toggleStop,
  type DraftStep,
} from './edit-chain';

const TEMPLATES: TemplateView[] = [
  {
    name: 'build-check',
    summary: 'builder → checker → reviewer',
    tasks: [
      { agent: 'builder', title: 'Build the change' },
      { agent: 'checker', title: 'Check it in a browser' },
      { agent: 'reviewer', title: 'Review the change' },
    ],
  },
];

const PROTOTYPE: TaskView[] = [
  { id: 'p', agent: 'prototyper', title: 'Prototype it', status: 'pending', checkpoint: 'fresh' },
  { id: 'b', agent: 'builder', title: 'Build it', status: 'pending' },
  { id: 'r', agent: 'reviewer', title: 'Review it', status: 'pending' },
];

/** investigator done, planner running, builder and reviewer waiting. */
const RUNNING: TaskView[] = [
  { id: 'i', agent: 'investigator', title: 'Look', status: 'done' },
  { id: 'l', agent: 'planner', title: 'Plan', status: 'running' },
  { id: 'b', agent: 'builder', title: 'Build it', status: 'pending' },
  { id: 'r', agent: 'reviewer', title: 'Review it', status: 'pending' },
];

/** The prototyper stops the card after its tasks by default; the others do not. */
const AGENTS = [{ name: 'prototyper', checkpoint: 'fresh' as const }, { name: 'builder' }, { name: 'checker' }];

const agents = (steps: readonly DraftStep[]) => steps.map((s) => s.agent);

describe('chainEditRefusal', () => {
  it('allows a card with a task left to start, queued, running or waiting for review', () => {
    expect(chainEditRefusal({ column: 'ready', tasks: PROTOTYPE })).toBeUndefined();
    expect(chainEditRefusal({ column: 'running', tasks: RUNNING })).toBeUndefined();
  });

  it('refuses a Done card, one with no task left, and one with plan edits waiting', () => {
    expect(chainEditRefusal({ column: 'done', tasks: PROTOTYPE })).toBe(
      'This card is done, so its chain can no longer change',
    );
    const finished = PROTOTYPE.map((t) => ({ ...t, status: 'done' as const }));
    expect(chainEditRefusal({ column: 'needs_review', tasks: finished })).toBe('The card has no tasks left to start');
    const proposal = { taskId: 'p', agent: 'prototyper', edits: [] };
    expect(chainEditRefusal({ column: 'needs_review', tasks: PROTOTYPE, proposal })).toContain('plan edits wait');
  });
});

describe('chainDraft', () => {
  it('puts the started tasks first, locked, then the waiting ones', () => {
    const tasks: TaskView[] = [
      { id: 'i', agent: 'investigator', title: 'Look', status: 'done' },
      { id: 'b', agent: 'builder', title: 'Build it', status: 'pending' },
      { id: 'r', agent: 'reviewer', title: 'Review it', status: 'cancelled' },
    ];
    const steps = chainDraft({ tasks });
    expect(steps.map((s) => [s.key, s.started])).toEqual([
      ['i', 'done'],
      ['r', 'cancelled'],
      ['b', undefined],
    ]);
    expect(firstFree(steps)).toBe(2);
    expect(steps.map(isWaiting)).toEqual([false, false, true]);
  });
});

describe('insertStep', () => {
  it('puts the agent’s step at the place, titled as the templates title its task', () => {
    const steps = insertStep(chainDraft({ tasks: PROTOTYPE }), 2, 'checker', { templates: TEMPLATES, agents: AGENTS });
    expect(agents(steps)).toEqual(['prototyper', 'builder', 'checker', 'reviewer']);
    expect(steps[2]).toEqual({ key: 'new-4', agent: 'checker', title: 'Check it in a browser' });
  });

  it('never puts a step before a started task, and gives each new step its own key', () => {
    const once = insertStep(chainDraft({ tasks: RUNNING }), 0, 'griller', { templates: TEMPLATES, agents: AGENTS });
    expect(agents(once)).toEqual(['investigator', 'planner', 'griller', 'builder', 'reviewer']);
    expect(once[2]?.title).toBe('Work as the griller');
    const twice = insertStep(removeAt(once, 3), 4, 'checker', { templates: TEMPLATES, agents: AGENTS });
    expect(new Set(twice.map((s) => s.key)).size).toBe(twice.length);
  });
});

describe('insertStep with default stops', () => {
  const BUILD: TaskView[] = [
    { id: 'b', agent: 'builder', title: 'Build it', status: 'pending' },
    { id: 'r', agent: 'reviewer', title: 'Review it', status: 'pending' },
  ];

  it('stops after a prototyper put in the middle', () => {
    const steps = insertStep(chainDraft({ tasks: BUILD }), 0, 'prototyper', { templates: [], agents: AGENTS });
    expect(steps.map((s) => s.checkpoint)).toEqual(['fresh', undefined, undefined]);
  });

  it('gives the waiting step a new last step follows its own default stop, and the new last step none', () => {
    const tasks: TaskView[] = [
      { id: 'b', agent: 'builder', title: 'Build it', status: 'pending' },
      { id: 'p', agent: 'prototyper', title: 'Prototype it', status: 'pending' },
    ];
    const steps = insertStep(chainDraft({ tasks }), 2, 'prototyper', { templates: [], agents: AGENTS });
    expect(steps.map((s) => s.checkpoint)).toEqual([undefined, 'fresh', undefined]);
  });

  it('leaves a started step it follows as it was', () => {
    const tasks: TaskView[] = [{ id: 'p', agent: 'prototyper', title: 'Prototype it', status: 'done' }];
    const steps = insertStep(chainDraft({ tasks }), 1, 'builder', { templates: [], agents: AGENTS });
    expect(steps[0]).not.toHaveProperty('checkpoint');
  });
});

describe('moveStep', () => {
  it('moves a waiting step into a gap, counted before the move, either way', () => {
    const steps = chainDraft({ tasks: PROTOTYPE });
    expect(agents(moveStep(steps, 0, 3))).toEqual(['builder', 'reviewer', 'prototyper']);
    expect(agents(moveStep(steps, 2, 0))).toEqual(['reviewer', 'prototyper', 'builder']);
    expect(agents(moveStep(steps, 1, 1))).toEqual(['prototyper', 'builder', 'reviewer']);
  });

  it('drops the stop of a step that ends up last', () => {
    const moved = moveStep(chainDraft({ tasks: PROTOTYPE }), 0, 3);
    expect(moved.at(-1)).not.toHaveProperty('checkpoint');
  });

  it('leaves a started step where it is, and puts nothing before one', () => {
    const steps = chainDraft({ tasks: RUNNING });
    expect(moveStep(steps, 1, 4)).toEqual(steps);
    expect(moveStep(steps, 3, 1)).toEqual(steps);
    expect(moveStep(steps, 3, 9)).toEqual(steps);
    expect(moveStep(steps, 9, 2)).toEqual(steps);
    expect(agents(moveStep(steps, 3, 2))).toEqual(['investigator', 'planner', 'reviewer', 'builder']);
  });
});

describe('swapAgent', () => {
  it('gives a waiting step another agent and its title, keeping its place and task', () => {
    const steps = swapAgent(chainDraft({ tasks: PROTOTYPE }), 1, 'checker', { templates: TEMPLATES, agents: AGENTS });
    expect(steps[1]).toEqual({ key: 'b', taskId: 'b', agent: 'checker', title: 'Check it in a browser' });
  });

  it('leaves a started step, or one given the agent it has, as it is', () => {
    const running = chainDraft({ tasks: RUNNING });
    expect(swapAgent(running, 0, 'checker', { templates: TEMPLATES, agents: AGENTS })).toEqual(running);
    const steps = chainDraft({ tasks: PROTOTYPE });
    expect(swapAgent(steps, 1, 'builder', { templates: TEMPLATES, agents: AGENTS })).toEqual(steps);
  });
});

describe('swapAgent with default stops', () => {
  it('gives a step swapped to a prototyper its stop, and takes it from one swapped away', () => {
    const steps = chainDraft({ tasks: PROTOTYPE });
    expect(swapAgent(steps, 1, 'prototyper', { templates: [], agents: AGENTS })[1]?.checkpoint).toBe('fresh');
    expect(swapAgent(steps, 0, 'builder', { templates: [], agents: AGENTS })[0]).not.toHaveProperty('checkpoint');
  });

  it('never makes the last step a stop', () => {
    const steps = chainDraft({ tasks: PROTOTYPE });
    expect(swapAgent(steps, 2, 'prototyper', { templates: [], agents: AGENTS })[2]).not.toHaveProperty('checkpoint');
  });
});

describe('removeAt', () => {
  it('takes a waiting step out, and the step left last stops being a stop', () => {
    const steps = removeAt(removeAt(chainDraft({ tasks: PROTOTYPE }), 2), 1);
    expect(steps).toEqual([{ key: 'p', taskId: 'p', agent: 'prototyper', title: 'Prototype it' }]);
  });

  it('never takes out a started step, nor its stop', () => {
    const started = PROTOTYPE.map((t, i) => (i === 0 ? { ...t, status: 'done' as const } : t));
    const steps = removeAt(removeAt(removeAt(chainDraft({ tasks: started }), 2), 1), 0);
    expect(steps).toEqual([
      { key: 'p', taskId: 'p', agent: 'prototyper', title: 'Prototype it', checkpoint: 'fresh', started: 'done' },
    ]);
  });
});

describe('toggleStop', () => {
  it('switches a waiting step’s stop on, starting fresh, and off', () => {
    const on = toggleStop(chainDraft({ tasks: PROTOTYPE }), 1);
    expect(on[1]?.checkpoint).toBe('fresh');
    expect(toggleStop(on, 1)[1]).not.toHaveProperty('checkpoint');
  });

  it('never makes the last step, or a started one, a stop', () => {
    const steps = chainDraft({ tasks: RUNNING });
    expect(toggleStop(steps, 3)).toEqual(steps);
    expect(toggleStop(steps, 0)).toEqual(steps);
  });
});

describe('editedChain and chainChanged', () => {
  it('sends each step with the task it keeps, a new step without one', () => {
    const steps = insertStep(chainDraft({ tasks: PROTOTYPE.slice(0, 2) }), 2, 'reviewer', {
      templates: [],
      agents: AGENTS,
    });
    expect(editedChain(steps)).toEqual([
      { taskId: 'p', agent: 'prototyper', title: 'Prototype it', checkpoint: 'fresh' },
      { taskId: 'b', agent: 'builder', title: 'Build it' },
      { agent: 'reviewer', title: 'Work as the reviewer' },
    ]);
  });

  it('sees a change only when the chain differs', () => {
    const card = { tasks: PROTOTYPE };
    expect(chainChanged(card, chainDraft(card))).toBe(false);
    expect(chainChanged(card, moveStep(chainDraft(card), 2, 1))).toBe(true);
    expect(chainChanged(card, toggleStop(chainDraft(card), 1))).toBe(true);
  });
});

describe('chainProblem', () => {
  it('asks for a task that has not started', () => {
    expect(chainProblem(chainDraft({ tasks: PROTOTYPE }))).toBeUndefined();
    expect(chainProblem(chainDraft({ tasks: RUNNING.slice(0, 2) }))).toBe(
      'A card needs at least one task that has not started',
    );
  });
});
