'use client';

import type { ReactElement } from 'react';
import type { CardDetailView } from '@agent-board/events';
import { fixLabel } from '../lib/card-detail';
import { serverApi } from './server-api';
import { useServerAction } from './use-server-action';

/**
 * Sends a failed task back to its agent to fix what it left out, such as plan edits the board could not read, with
 * no comment to write. Nothing unless the card stopped for such a failure.
 */
export function FixButton({ card }: { readonly card: CardDetailView }): ReactElement | null {
  const { busy, error, act } = useServerAction();
  const label = fixLabel(card);
  if (label === undefined) return null;
  return (
    <>
      <button
        type="button"
        className="primary"
        disabled={busy}
        onClick={() => {
          act(() => serverApi.askToFix(card.id), { toast: 'Sent back to fix' });
        }}
      >
        {busy ? 'Asking…' : label}
      </button>
      {error !== undefined && <p className="error">{error}</p>}
    </>
  );
}
