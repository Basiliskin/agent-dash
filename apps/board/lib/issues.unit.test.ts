import { describe, expect, it } from 'vitest';
import { issueSyncLine } from './issues';

describe('issueSyncLine', () => {
  it('says which repo was read and when, why it is not syncing, or that it has not run yet', () => {
    const at = new Date(2026, 10, 16, 9, 5).toISOString();
    expect(issueSyncLine({ repo: 'o/r', lastSyncAt: at, problems: [] })).toBe(
      'Issues labelled agent-board on o/r, last read Mon 16 Nov, 09:05',
    );
    expect(issueSyncLine({ error: 'no GitHub origin', problems: [] })).toBe('Not syncing: no GitHub origin');
    expect(issueSyncLine({ repo: 'o/r', problems: [] })).toBe('Not synced yet');
    expect(issueSyncLine({ problems: [] })).toBe('Not synced yet');
  });
});
