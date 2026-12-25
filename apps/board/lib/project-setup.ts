import type { ProjectSettingsProposal } from '@agent-board/events';

/** The project settings a setup card proposes, one line each, as approving would set them. */
export function settingsLines(settings: ProjectSettingsProposal): string[] {
  const list = (names: readonly string[]): string => (names.length === 0 ? 'none' : names.join(', '));
  return [
    `Toolchains: ${list(settings.toolchains)}`,
    ...(settings.services === undefined ? [] : [`Services: ${list(settings.services)}`]),
    `Review steps: ${list(settings.reviewSteps)}`,
    `Strictness: ${settings.strictness ?? 'unchanged'}`,
  ];
}
