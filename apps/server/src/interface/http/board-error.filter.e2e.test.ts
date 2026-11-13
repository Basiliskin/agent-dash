import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BoardErrorFilter } from './board-error.filter.js';
import { bootApp, type BootedApp } from './boot-app.test.js';

describe(BoardErrorFilter.name, () => {
  let booted: BootedApp;

  beforeAll(async () => {
    booted = await bootApp();
  });

  afterAll(async () => {
    await booted.app.close();
  });

  it('turns a missing card into 404 with its message', async () => {
    const response = await fetch(`${booted.url}/cards/missing`);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ statusCode: 404, message: 'Card missing not found' });
  });
});
