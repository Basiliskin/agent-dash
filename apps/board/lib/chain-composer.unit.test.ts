import { describe, expect, it } from 'vitest';
import type { TemplateView } from '@agent-board/events';
import {
  addStep,
  agentStop,
  withAgentStop,
  chainPick,
  exactTemplate,
  newTemplateBody,
  removeStep,
  startsLike,
  stepTitle,
  templateName,
  templateProblem,
  templateSteps,
  toggleCheckpoint,
} from './chain-composer';

const BUILD: TemplateView = {
  name: 'build',
  summary: 'Build, then review: for work that is already clear',
  tasks: [
    { agent: 'builder', title: 'Build the change' },
    { agent: 'reviewer', title: 'Review the change' },
  ],
};
const PROTOTYPE: TemplateView = {
  name: 'prototype',
  summary: 'Prototype, then build',
  tasks: [
    { agent: 'prototyper', title: 'Prototype it', checkpoint: 'fresh' },
    { agent: 'builder', title: 'Build what was decided' },
  ],
};
const TEMPLATES = [BUILD, PROTOTYPE];
/** The prototyper stops the card after its tasks by default; the others do not. */
const AGENTS = [{ name: 'prototyper', checkpoint: 'fresh' as const }, { name: 'builder' }, { name: 'reviewer' }];

describe('composing steps', () => {
  it('names a new step as the first template with its agent does, else after the agent', () => {
    expect(stepTitle('reviewer', TEMPLATES)).toBe('Review the change');
    expect(stepTitle('checker', TEMPLATES)).toBe('Work as the checker');
    expect(addStep([], 'builder', TEMPLATES, AGENTS)).toEqual([{ agent: 'builder', title: 'Build the change' }]);
  });

  it('loads a template’s steps as a copy', () => {
    const steps = templateSteps(PROTOTYPE);
    expect(steps).toEqual(PROTOTYPE.tasks);
    expect(steps[0]).not.toBe(PROTOTYPE.tasks[0]);
  });

  it('toggles a checkpoint, never on the last step, and drops it from a step left last', () => {
    const steps = templateSteps(BUILD);
    const stopped = toggleCheckpoint(steps, 0);
    expect(stopped[0]).toEqual({ agent: 'builder', title: 'Build the change', checkpoint: 'fresh' });
    expect(toggleCheckpoint(stopped, 0)[0]).toEqual({ agent: 'builder', title: 'Build the change' });
    expect(toggleCheckpoint(steps, 1)).toEqual(steps);
    expect(removeStep(stopped, 1)).toEqual([{ agent: 'builder', title: 'Build the change' }]);
    expect(removeStep(stopped, 0)).toEqual([{ agent: 'reviewer', title: 'Review the change' }]);
    expect(removeStep([], 0)).toEqual([]);
  });
});

describe('default stops', () => {
  it('reads an agent’s default stop, none for an agent without one or not listed', () => {
    expect(agentStop('prototyper', AGENTS)).toBe('fresh');
    expect(agentStop('builder', AGENTS)).toBeUndefined();
    expect(agentStop('ghost', AGENTS)).toBeUndefined();
  });

  it('gives a step its agent’s default stop, keeping a stop it has and leaving others as they are', () => {
    const prototyper = { agent: 'prototyper', title: 'P' };
    expect(withAgentStop(prototyper, AGENTS)).toEqual({ ...prototyper, checkpoint: 'fresh' });
    expect(withAgentStop({ ...prototyper, checkpoint: 'continue' as const }, AGENTS).checkpoint).toBe('continue');
    expect(withAgentStop({ agent: 'builder', title: 'B' }, AGENTS)).toEqual({ agent: 'builder', title: 'B' });
  });

  it('stops after a prototyper once a step follows it, never while it is last', () => {
    const alone = addStep([], 'prototyper', TEMPLATES, AGENTS);
    expect(alone).toEqual([{ agent: 'prototyper', title: 'Prototype it' }]);
    expect(addStep(alone, 'builder', TEMPLATES, AGENTS)).toEqual([
      { agent: 'prototyper', title: 'Prototype it', checkpoint: 'fresh' },
      { agent: 'builder', title: 'Build the change' },
    ]);
  });

  it('gives a new step that is not last its agent’s stop, and a builder before a reviewer none', () => {
    const builder = addStep([], 'builder', TEMPLATES, AGENTS);
    expect(addStep(builder, 'reviewer', TEMPLATES, AGENTS)).toEqual(templateSteps(BUILD));
    const steps = addStep(addStep(builder, 'prototyper', TEMPLATES, AGENTS), 'reviewer', TEMPLATES, AGENTS);
    expect(steps.map((s) => s.checkpoint)).toEqual([undefined, 'fresh', undefined]);
  });

  it('keeps off a stop the user turned off, on a step that is no longer last', () => {
    const composed = addStep(addStep([], 'prototyper', TEMPLATES, AGENTS), 'builder', TEMPLATES, AGENTS);
    const unpressed = toggleCheckpoint(composed, 0);
    expect(addStep(unpressed, 'reviewer', TEMPLATES, AGENTS)).toEqual([
      { agent: 'prototyper', title: 'Prototype it' },
      { agent: 'builder', title: 'Build the change' },
      { agent: 'reviewer', title: 'Review the change' },
    ]);
  });
});

describe('filtering templates', () => {
  it('keeps the templates whose chain starts with the composed agents', () => {
    const builder = addStep([], 'builder', TEMPLATES, AGENTS);
    expect(TEMPLATES.filter((t) => startsLike(t, []))).toEqual(TEMPLATES);
    expect(TEMPLATES.filter((t) => startsLike(t, builder))).toEqual([BUILD]);
    expect(TEMPLATES.filter((t) => startsLike(t, addStep(builder, 'checker', TEMPLATES, AGENTS)))).toEqual([]);
  });

  it('finds the template that is the composed chain, checkpoints included', () => {
    expect(exactTemplate(TEMPLATES, templateSteps(PROTOTYPE))).toBe(PROTOTYPE);
    expect(exactTemplate(TEMPLATES, removeStep(templateSteps(BUILD), 1))).toBeUndefined();
    expect(exactTemplate(TEMPLATES, toggleCheckpoint(templateSteps(BUILD), 0))).toBeUndefined();
  });
});

describe('chainPick', () => {
  it('sends the matching template, one agent alone, the steps for this card only, or nothing', () => {
    expect(chainPick(templateSteps(BUILD), TEMPLATES)).toEqual({ template: 'build' });
    expect(chainPick(addStep([], 'checker', TEMPLATES, AGENTS), TEMPLATES)).toEqual({ agent: 'checker' });
    const steps = addStep(templateSteps(BUILD), 'checker', TEMPLATES, AGENTS);
    expect(chainPick(steps, TEMPLATES)).toEqual({ tasks: steps });
    expect(chainPick([], TEMPLATES)).toEqual({});
  });
});

describe('saving a template', () => {
  it('makes a file name from what was typed', () => {
    expect(templateName('  Grill & Plan! ')).toBe('grill-plan');
    expect(templateName('2 step build')).toBe('step-build');
    expect(templateName('???')).toBe('');
  });

  it('writes the summary as the agents, then what it is for', () => {
    const steps = templateSteps(PROTOTYPE);
    expect(newTemplateBody('Proto Build', ' for a quick try ', steps)).toEqual({
      name: 'proto-build',
      summary: 'prototyper → builder: for a quick try',
      tasks: steps,
    });
  });

  it('says what is missing before it can be saved', () => {
    const steps = templateSteps(BUILD);
    expect(templateProblem('x', 'for y', [], TEMPLATES)).toBe('Add an agent first');
    expect(templateProblem(' ', 'for y', steps, TEMPLATES)).toBe('Give it a name');
    expect(templateProblem('Build', 'for y', steps, TEMPLATES)).toBe('There is already a template named build');
    expect(templateProblem('mine', ' ', steps, TEMPLATES)).toBe('Say what it is for');
    expect(templateProblem('mine', 'for y', steps, TEMPLATES)).toBeUndefined();
  });
});
