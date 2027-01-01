import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AgentView, TemplateView } from '@agent-board/events';
import { BoardController } from './board.controller.js';
import { bootApp, type BootedApp } from './boot-app.test.js';

describe(BoardController.name, () => {
  let booted: BootedApp;

  beforeAll(async () => {
    booted = await bootApp();
  });

  afterAll(async () => {
    await booted.app.close();
  });

  it('lists the agents from the agents folder', async () => {
    const response = await fetch(`${booted.url}/agents`);
    expect(response.status).toBe(200);
    const agents = (await response.json()) as AgentView[];
    expect(agents.map((a) => a.name)).toEqual([
      'architect',
      'auditor',
      'builder',
      'checker',
      'design-reviewer',
      'griller',
      'guardrails-auditor',
      'inventor',
      'investigator',
      'planner',
      'product-reviewer',
      'prototyper',
      'reviewer',
      'routine-writer',
      'security-reviewer',
      'spec-writer',
      'ticket-writer',
    ]);
    expect(agents[8]).toMatchObject({ web: true, maxTurns: 80, timeLimitMinutes: 45 });
    expect(agents[3]).toMatchObject({ name: 'checker', servers: [{ name: 'playwright' }] });
  });

  it('lists the chain templates from the templates folder', async () => {
    const templates = (await (await fetch(`${booted.url}/templates`)).json()) as TemplateView[];
    expect(templates.map((t) => [t.name, t.tasks.map((task) => task.agent)])).toEqual([
      ['architect', ['architect', 'planner', 'builder', 'reviewer']],
      ['architect-check', ['architect', 'planner', 'builder', 'reviewer', 'checker']],
      ['architect-prototype', ['architect', 'prototyper', 'builder', 'reviewer', 'checker']],
      ['audit', ['auditor']],
      ['build', ['builder', 'reviewer']],
      ['build-check', ['builder', 'checker', 'reviewer']],
      ['build-design', ['builder', 'checker', 'design-reviewer', 'reviewer']],
      ['full', ['investigator', 'planner', 'builder', 'reviewer']],
      ['grill-build', ['griller', 'planner', 'builder', 'reviewer']],
      ['invent', ['inventor', 'builder', 'reviewer']],
      ['investigate-check', ['investigator', 'planner', 'builder', 'reviewer', 'checker']],
      ['plan-product', ['planner', 'product-reviewer', 'builder', 'reviewer']],
      ['prototype', ['prototyper', 'builder', 'reviewer']],
      ['prototype-check', ['prototyper', 'builder', 'reviewer', 'checker']],
      ['setup', ['guardrails-auditor', 'builder', 'reviewer']],
      ['spec-tickets', ['griller', 'spec-writer', 'ticket-writer']],
    ]);
  });

  it('lists no lessons before any were asked for', async () => {
    expect(await (await fetch(`${booted.url}/lessons`)).json()).toEqual([]);
  });

  it('says how many cards run and how many may', async () => {
    const response = await fetch(`${booted.url}/capacity`);
    expect(await response.json()).toEqual({ running: 0, limit: 3, usageHold: 0.8, heldForUsage: false });
  });
});
