'use client';

import type { ReactElement } from 'react';
import type { CardDetailView } from '@agent-board/events';
import { reviewActions } from '../lib/card-detail';
import { ActButton } from './act-button';
import { serverApi } from './server-api';
import type { ServerAction } from './use-server-action';

/**
 * Approve, when the card allows it. For a repo card it pushes the branch and opens a pull request, which takes
 * seconds, so the button says so and takes no second click meanwhile.
 */
export function ApproveButton({ card, server }: { card: CardDetailView; server: ServerAction }): ReactElement | null {
  const { canApprove, approveLabel, approvingLabel, approvedToast } = reviewActions(card);
  if (!canApprove) return null;
  return (
    <ActButton
      server={server}
      id={`approve:${card.id}`}
      label={approveLabel}
      busyLabel={approvingLabel}
      className="primary"
      toast={approvedToast}
      call={() => serverApi.approve(card.id)}
    />
  );
}
