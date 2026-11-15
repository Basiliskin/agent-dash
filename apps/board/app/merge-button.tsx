'use client';

import type { ReactElement } from 'react';
import type { CardDetailView } from '@agent-board/events';
import { canMerge } from '../lib/board';
import { ActButton } from './act-button';
import { serverApi } from './server-api';
import type { ServerAction } from './use-server-action';

/**
 * Merge PR, for a Done card whose pull request is still open: the server marks it ready and squash-merges it on
 * GitHub, deleting its branch. When GitHub refuses (failing checks, conflicts), its reason shows as the error.
 */
export function MergeButton({ card, server }: { card: CardDetailView; server: ServerAction }): ReactElement | null {
  if (!canMerge(card)) return null;
  return (
    <ActButton
      server={server}
      id={`merge:${card.id}`}
      label="Merge PR"
      busyLabel="Merging…"
      className="primary"
      call={() => serverApi.mergePullRequest(card.id)}
    />
  );
}
