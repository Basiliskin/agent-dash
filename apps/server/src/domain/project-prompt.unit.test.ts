import { describe, expect, it } from 'vitest';
import { projectSection, type PromptProject } from './project-prompt.js';

const SHOP: PromptProject = { name: 'tiny-shop', description: 'A cart service.', folder: '/code/tiny-shop' };

describe('projectSection', () => {
  it('names the project with its description, leaving out an empty one', () => {
    expect(projectSection(SHOP, true)).toEqual(['# Project: tiny-shop', '', 'A cart service.', '']);
    expect(projectSection({ ...SHOP, description: '' }, true)).toEqual(['# Project: tiny-shop', '']);
  });

  it('tells repo work of the project check, and general work not', () => {
    const checked = { ...SHOP, check: { command: 'npm run test:e2e', timeoutMinutes: 15 } };
    expect(projectSection(checked, true).join('\n')).toContain('the board runs `npm run test:e2e`');
    expect(projectSection(checked, false)).toEqual(projectSection(SHOP, false));
  });
});
