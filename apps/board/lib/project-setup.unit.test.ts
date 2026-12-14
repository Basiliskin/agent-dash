import { describe, expect, it } from 'vitest';
import { settingsLines } from './project-setup';

describe('settingsLines', () => {
  it('lists each setting, with none for an empty list and unchanged for no strictness', () => {
    expect(
      settingsLines({ toolchains: ['rust'], reviewSteps: ['reviewer', 'security-reviewer'], strictness: 'strict' }),
    ).toEqual(['Toolchains: rust', 'Review steps: reviewer, security-reviewer', 'Strictness: strict']);
    expect(settingsLines({ toolchains: [], reviewSteps: [] })).toEqual([
      'Toolchains: none',
      'Review steps: none',
      'Strictness: unchanged',
    ]);
  });
});
