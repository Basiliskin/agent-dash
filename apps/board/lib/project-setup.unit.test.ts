import { describe, expect, it } from 'vitest';
import { settingsLines } from './project-setup';

describe('settingsLines', () => {
  it('lists each setting, with none for an empty list, unchanged for no strictness and no services line', () => {
    const settings = { toolchains: ['rust'], services: ['mysql', 'redis'], reviewSteps: ['reviewer'] };
    expect(settingsLines({ ...settings, strictness: 'strict' })).toEqual([
      'Toolchains: rust',
      'Services: mysql, redis',
      'Review steps: reviewer',
      'Strictness: strict',
    ]);
    expect(settingsLines({ ...settings, services: [] })).toContain('Services: none');
    expect(settingsLines({ toolchains: [], reviewSteps: [] })).toEqual([
      'Toolchains: none',
      'Review steps: none',
      'Strictness: unchanged',
    ]);
  });
});
