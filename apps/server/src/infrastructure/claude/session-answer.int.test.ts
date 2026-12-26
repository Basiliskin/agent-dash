import { describe, expect, it } from 'vitest';
import { failedSession, readAnswer } from './session-answer.js';

describe(readAnswer.name, () => {
  it("reads the session's text and cost, counting a missing cost as free", () => {
    expect(readAnswer('{"result":"hi","total_cost_usd":0.5}', 'test')).toEqual({ text: 'hi', costUsd: 0.5 });
    expect(readAnswer('{"result":"hi"}', 'test')).toEqual({ text: 'hi', costUsd: 0 });
  });

  it('names the session when it ended with an error or printed no result', () => {
    expect(() => readAnswer('{"is_error":true,"result":"Reached the turn limit"}', 'failure analysis')).toThrow(
      'The failure analysis session failed: Reached the turn limit',
    );
    expect(() => readAnswer('{}', 'drafting')).toThrow('The drafting session failed: no result');
  });
});

describe(failedSession.name, () => {
  it('gives a time limit in minutes, and why the program could not start', () => {
    const killed = Object.assign(new Error('Command failed: claude -p PROMPT'), { killed: true, signal: 'SIGTERM' });
    expect(failedSession(killed, 'drafting', 180_000).message).toBe('The drafting session took longer than 3 minutes');
    const missing = Object.assign(new Error('spawn claude ENOENT'), { code: 'ENOENT' });
    expect(failedSession(missing, 'drafting', 1).message).toBe('The drafting session failed: spawn claude ENOENT');
  });
});
