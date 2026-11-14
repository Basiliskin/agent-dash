'use client';

import type { ReactElement } from 'react';
import type { CardTileView, ChainStepView } from '@agent-board/events';
import { cardAction, cardBadges, cardFacts, cardTone } from '../lib/board';

interface TileProps {
  readonly card: CardTileView;
  /** The name of the card's project, when it has one. */
  readonly project: string | undefined;
  readonly selected: boolean;
  readonly now: Date;
  readonly onSelect: (id: string) => void;
  readonly onAction: (card: CardTileView) => void;
}

/** One card in the list: why it waits, what it is doing, its chain, and its one quick action. */
export function BoardTile({ card, project, selected, now, onSelect, onAction }: TileProps): ReactElement {
  const tone = cardTone(card);
  const action = cardAction(card);
  return (
    <article
      className={`tile${tone ? ` tone-${tone}` : ''}${selected ? ' selected' : ''}`}
      aria-current={selected}
      onClick={() => {
        onSelect(card.id);
      }}
    >
      <div className="tile-top">
        {cardBadges(card).map((badge) => (
          <span key={badge.text} className={`chip tone-${badge.tone}`}>
            {badge.text}
          </span>
        ))}
        {project !== undefined && <span className="tile-project">{project}</span>}
      </div>
      <h3 className="tile-title">{card.title}</h3>
      {card.review && <p className="tile-why">{card.review.summary}</p>}
      {card.now !== undefined && card.column === 'running' && <p className="tile-now">{card.now}</p>}
      <div className="tile-foot">
        <ChainPips chain={card.chain} />
        <span className="tile-facts">{cardFacts(card, now)}</span>
      </div>
      {action.kind !== 'none' && (
        <button
          type="button"
          className={action.kind === 'kill' ? 'danger' : 'primary'}
          onClick={(event) => {
            event.stopPropagation();
            onAction(card);
          }}
        >
          {action.label}
        </button>
      )}
    </article>
  );
}

/** One dot per task, coloured by status, with the agent's initial; the agent's name and status on hover. */
function ChainPips({ chain }: { readonly chain: readonly ChainStepView[] }): ReactElement {
  return (
    <span className="pips">
      {chain.map((step) => (
        <span
          key={step.taskId}
          className={`pip ${step.status}`}
          title={`${step.agent}: ${step.status}${step.failure ? ` (${step.failure})` : ''}`}
        >
          {step.agent.slice(0, 1).toUpperCase()}
        </span>
      ))}
    </span>
  );
}
