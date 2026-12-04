import { describe, expect, it } from 'vitest';
import { DEFAULT_BOARD_URL, failureMessage, httpBoardApi } from './board-api.js';

/** A `fetch` that records each call and answers with the given status and body. */
function fakeFetch(status: number, body: string) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const fn = ((url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return Promise.resolve(new Response(body, { status }));
  }) as typeof fetch;
  return { fn, calls };
}

describe('httpBoardApi', () => {
  it('gets and posts JSON at the board’s URL', async () => {
    const { fn, calls } = fakeFetch(200, '{"id":"c1"}');
    const api = httpBoardApi('http://localhost:4311/', fn);
    await expect(api.get('/cards')).resolves.toEqual({ id: 'c1' });
    await expect(api.post('/cards/c1/reject', { comment: 'x' })).resolves.toEqual({ id: 'c1' });
    await api.post('/cards/c1/fix');
    expect(calls.map((c) => [c.url, c.init?.method, c.init?.body])).toEqual([
      ['http://localhost:4311/cards', 'GET', undefined],
      ['http://localhost:4311/cards/c1/reject', 'POST', '{"comment":"x"}'],
      ['http://localhost:4311/cards/c1/fix', 'POST', '{}'],
    ]);
    expect(DEFAULT_BOARD_URL).toBe('http://localhost:4311');
  });

  it('throws the board’s own reason when it refuses', async () => {
    const api = httpBoardApi('http://b', fakeFetch(409, '{"statusCode":409,"message":"Card is Done"}').fn);
    await expect(api.get('/cards/x')).rejects.toThrow('Card is Done');
  });

  it('says so when the board is not running', async () => {
    const api = httpBoardApi('http://b', () => Promise.reject(new TypeError('fetch failed')));
    await expect(api.get('/cards')).rejects.toThrow('The board is not running at http://b');
  });
});

describe('failureMessage', () => {
  it('reads the message, a list of messages, plain text, or falls back to the status', () => {
    expect(failureMessage(400, '{"message":"title is needed"}')).toBe('title is needed');
    expect(failureMessage(400, '{"message":["a","b"]}')).toBe('a; b');
    expect(failureMessage(502, ' Bad gateway ')).toBe('Bad gateway');
    expect(failureMessage(500, '{"error":1}')).toBe('{"error":1}');
    expect(failureMessage(500, '')).toBe('The board answered 500');
  });
});
