import { describe, expect, it } from 'vitest';
import { readAnswer } from './session-answer.js';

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
