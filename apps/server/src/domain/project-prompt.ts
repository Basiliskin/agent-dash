import type { ProjectCheck, ProjectFields } from '@agent-board/events';
import { checkPrompt } from './project-check.js';

/** The card's project as a task's prompt tells of it. */
export type PromptProject = ProjectFields & { readonly check?: ProjectCheck };

/**
 * The project the card belongs to, its description as background, and for repo work the check the board runs after
 * the task, so the agent does not try to run in the sandbox what only runs outside it, such as browser tests.
 */
export function projectSection(project: PromptProject, repo: boolean): string[] {
  const about = project.description === '' ? [] : [project.description, ''];
  const check = repo && project.check ? [checkPrompt(project.check), ''] : [];
  return [`# Project: ${project.name}`, '', ...about, ...check];
}
