// The New card dialog saves a composed chain as a template: the answer is every template, the file is written as a
// person would write it, `template.saved` is recorded, and a taken name, a bad body or an unknown agent is refused.
// A card can also take a chain composed for it alone.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cpSync, existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CardSummaryView, TemplateView } from '@agent-board/events';
import { TemplatesController } from './templates.controller.js';
import { bootApp, type BootedApp } from './boot-app.test.js';

let booted: BootedApp;
// A copy, so saving never writes into the repo's own templates.
const templatesDir = join(mkdtempSync(join(tmpdir(), 'board-templates-')), 'templates');

beforeAll(async () => {
  cpSync(join(import.meta.dirname, '../../../../../templates'), templatesDir, { recursive: true });
  booted = await bootApp({ AGENT_BOARD_TEMPLATES_DIR: templatesDir });
});

afterAll(async () => {
  await booted.app.close();
});

function post(path: string, body: unknown): Promise<Response> {
  return fetch(`${booted.url}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const TEMPLATE = {
  name: 'investigate-build',
  summary: 'investigator → builder: for a bug',
  tasks: [
    { agent: 'investigator', title: 'Investigate it', checkpoint: 'fresh' },
    { agent: 'builder', title: 'Build it' },
  ],
};

describe(TemplatesController.name, () => {
  it('writes the template, records template.saved and answers with every template', async () => {
    const response = await post('/templates', TEMPLATE);
    expect(response.status).toBe(201);
    const templates = (await response.json()) as TemplateView[];
    expect(templates.find((t) => t.name === 'investigate-build')).toEqual(TEMPLATE);
    expect(JSON.parse(readFileSync(join(templatesDir, 'investigate-build.json'), 'utf8'))).toEqual({
      summary: TEMPLATE.summary,
      tasks: [
        { agent: 'investigator', title: 'Investigate it', checkpoint: true },
        { agent: 'builder', title: 'Build it' },
      ],
    });
    const db = new DatabaseSync(join(booted.dataDir, 'board.db'), { readOnly: true });
    const rows = db.prepare("SELECT card_id FROM domain_events WHERE type = 'template.saved'").all();
    db.close();
    expect(rows).toEqual([{ card_id: 'template:investigate-build' }]);
  });

  it('refuses a taken name, a bad body, an unknown agent and a checkpoint at the end, writing nothing', async () => {
    expect((await post('/templates', { ...TEMPLATE, name: 'build' })).status).toBe(409);
    expect((await post('/templates', { ...TEMPLATE, name: 'x', tasks: 'builder' })).status).toBe(400);
    const ghost = [{ agent: 'ghost', title: 'Haunt' }];
    expect((await post('/templates', { ...TEMPLATE, name: 'x', tasks: ghost })).status).toBe(400);
    const stop = [{ agent: 'builder', title: 'B', checkpoint: 'fresh' }];
    expect((await post('/templates', { ...TEMPLATE, name: 'x', tasks: stop })).status).toBe(409);
    expect(existsSync(join(templatesDir, 'x.json'))).toBe(false);
  });

  it('makes a card with a chain composed for it alone', async () => {
    const response = await post('/cards', { title: 'T', goal: 'G', work: 'general', tasks: TEMPLATE.tasks });
    expect(response.status).toBe(201);
    const card = (await response.json()) as CardSummaryView;
    expect(card.chain.map((step) => step.agent)).toEqual(['investigator', 'builder']);
  });
});
