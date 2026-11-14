import type { IssueSyncView } from '@agent-board/events';
import { formatRunTime } from './schedules';

/** One line on how the GitHub Issues sync stands. */
export function issueSyncLine(view: IssueSyncView): string {
  if (view.error !== undefined) return `Not syncing: ${view.error}`;
  if (view.repo === undefined || view.lastSyncAt === undefined) return 'Not synced yet';
  return `Issues labelled agent-board on ${view.repo}, last read ${formatRunTime(view.lastSyncAt)}`;
}
