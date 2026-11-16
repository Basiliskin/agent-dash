// The Agents page makes a new agent folder from a skill: the answer is every agent, the folder holds role.md,
// agent.json and the skill's files, and a taken name, a bad body or a skill without SKILL.md is refused.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AgentView } from '@agent-board/events';
import { AgentsController } from './agents.controller.js';
import { bootApp, type BootedApp } from './boot-app.test.js';

let booted: BootedApp;

beforeAll(async () => {
  booted = await bootApp();
});

afterAll(async () => {
  await booted.app.close();
});

function post(body: unknown): Promise<Response> {
  return fetch(`${booted.url}/agents`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const base64 = (text: string) => Buffer.from(text).toString('base64');

const AGENT = {
  name: 'pdf-forms',
  role: 'Fills in PDF forms.',
  tools: ['Bash', 'Read'],
  maxTurns: 60,
  timeLimitMinutes: 30,
  skill: {
    name: 'pdf-forms',
    files: [
      { path: 'SKILL.md', data: base64('---\nname: pdf-forms\n---\nFill forms.\n') },
      { path: 'scripts/fill.py', data: base64('print(1)\n') },
    ],
  },
};

describe(AgentsController.name, () => {
  it('makes the agent’s folder from the skill and answers with every agent', async () => {
    const response = await post(AGENT);
    expect(response.status).toBe(201);
    const agents = (await response.json()) as AgentView[];
    expect(agents.find((a) => a.name === 'pdf-forms')).toMatchObject({
      summary: 'Fills in PDF forms.',
      tools: ['Bash', 'Read'],
      skills: ['pdf-forms'],
    });
    const folder = join(booted.agentsDir, 'pdf-forms');
    expect(JSON.parse(readFileSync(join(folder, 'agent.json'), 'utf8'))).toEqual({
      tools: ['Bash', 'Read'],
      maxTurns: 60,
      timeLimitMinutes: 30,
      skills: ['pdf-forms'],
    });
    expect(readFileSync(join(folder, 'skills/pdf-forms/scripts/fill.py'), 'utf8')).toBe('print(1)\n');
  });

  it('refuses a taken name, a bad body and a skill without SKILL.md, writing nothing', async () => {
    expect((await post({ ...AGENT, name: 'builder' })).status).toBe(409);
    expect((await post({ ...AGENT, name: 'x', tools: 'Bash' })).status).toBe(400);
    expect((await post({ ...AGENT, name: 'x', maxTurns: '60' })).status).toBe(400);
    expect((await post({ ...AGENT, name: 'x', skill: { name: 'x', files: {} } })).status).toBe(400);
    expect((await post({ ...AGENT, name: 'x', skill: { name: 'x', files: [{ path: 'a' }] } })).status).toBe(400);
    const noSkillFile = { name: 'x', files: [{ path: 'README.md', data: base64('hi') }] };
    expect((await post({ ...AGENT, name: 'x', skill: noSkillFile })).status).toBe(409);
    expect(existsSync(join(booted.agentsDir, 'x'))).toBe(false);
  });
});
