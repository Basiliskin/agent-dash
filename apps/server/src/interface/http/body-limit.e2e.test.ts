import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootApp, type BootedApp } from './boot-app.test.js';
import { MAX_JSON_BODY, allowAttachmentBodies } from './body-limit.js';

let booted: BootedApp;

beforeAll(async () => {
  booted = await bootApp();
});

afterAll(async () => {
  await booted.app.close();
});

describe(allowAttachmentBodies.name, () => {
  it(`takes a JSON body far past Express’s 100 KB default, up to ${MAX_JSON_BODY}`, async () => {
    const data = Buffer.alloc(5 * 1024 * 1024, 1).toString('base64');
    const attachments = [{ number: 1, name: 'big.bin', mediaType: 'application/octet-stream', data }];
    const response = await fetch(`${booted.url}/cards`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Big', goal: 'See [file 1]', attachments }),
    });
    expect(response.status).toBe(201);
    expect(MAX_JSON_BODY).toBe('140mb');
  });
});
