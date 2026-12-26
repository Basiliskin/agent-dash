// Requests of the Routines page that are no request at all are refused before anything runs.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootApp, type BootedApp } from './boot-app.test.js';
import { parseNewRoutineBody, parseRoutineBody, parseRoutineWriterBody } from './routine-bodies.js';

let booted: BootedApp;

beforeAll(async () => {
  booted = await bootApp();
});

afterAll(async () => {
  await booted.app.close();
});

async function status(method: string, path: string, body: unknown): Promise<number> {
  const headers = { 'content-type': 'application/json' };
  return (await fetch(`${booted.url}${path}`, { method, headers, body: JSON.stringify(body) })).status;
}

const FIELDS = { title: 'A', cron: '0 9 * * *', instructions: 'Reviews' };

describe('the bodies of routine requests', () => {
  it(`${parseNewRoutineBody.name} and ${parseRoutineBody.name} need a name and an object`, async () => {
    expect(await status('POST', '/routines', FIELDS)).toBe(400);
    expect(await status('POST', '/routines/trials', { ...FIELDS, name: ' ' })).toBe(400);
    expect(await status('PUT', '/routines/a', [])).toBe(400);
  });

  it(`${parseRoutineWriterBody.name} needs a talk that ends with the user’s message, and an object for a draft`, async () => {
    const user = { from: 'user', text: 'My reviews' };
    for (const messages of [undefined, [], [null], [{ ...user, from: 'writer' }], [{ ...user, text: ' ' }], ['x']]) {
      expect(await status('POST', '/routines/writer', { messages })).toBe(400);
    }
    expect(await status('POST', '/routines/writer', { messages: [user], draft: 'x' })).toBe(400);
  });
});
