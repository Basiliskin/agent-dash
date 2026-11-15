'use client';

import { useState, type ReactElement } from 'react';
import type { CardDetailView } from '@agent-board/events';
import { costRoom } from '../lib/card-detail';
import { ActButton } from './act-button';
import { serverApi } from './server-api';
import type { ServerAction } from './use-server-action';

interface CostLimitProps {
  readonly card: CardDetailView;
  /** Runs the server call, showing its error and what it changed the way the page around it does. */
  readonly server: ServerAction;
}

/**
 * What a send-back may still spend. Once the card is past its cost limit, a box to raise its own limit, since no
 * send-back can run until then.
 */
export function CostLimit({ card, server }: CostLimitProps): ReactElement {
  const room = costRoom(card);
  const [limit, setLimit] = useState(String(room.suggestedLimitUsd));
  if (!room.over) return <p className="dim cost-room">{room.text}</p>;
  const raised = Number(limit);
  return (
    <div className="cost-limit">
      <p>{room.text}</p>
      <label>
        New limit $
        <input
          type="number"
          min={Math.ceil(card.costLimitUsd)}
          step={1}
          value={limit}
          onChange={(e) => {
            setLimit(e.target.value);
          }}
        />
      </label>
      <ActButton
        server={server}
        id={`raise:${card.id}`}
        label="Raise limit"
        busyLabel="Raising…"
        toast="Cost limit raised"
        className="primary"
        disabled={!(raised > card.costLimitUsd)}
        call={() => serverApi.raiseCostLimit(card.id, raised)}
      />
    </div>
  );
}
