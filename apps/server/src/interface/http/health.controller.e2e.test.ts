import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootApp, type BootedApp } from './boot-app.test.js';
import { HealthController } from './health.controller.js';

describe(HealthController.name, () => {
  let booted: BootedApp;

  beforeAll(async () => {
    booted = await bootApp();
  });

  afterAll(async () => {
    await booted.app.close();
  });

  it('answers GET /health with ok', async () => {
    const response = await fetch(`${booted.url}/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });
});
