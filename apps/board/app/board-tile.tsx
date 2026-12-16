'use client';

import type { CSSProperties, ReactElement } from 'react';
import type { CardSummaryView, CardTileView, ChainStepView } from '@agent-board/events';
import { canDelete, canPutAway, deleteQuestion } from '../lib/archive';
import { canDiscard, discardQuestion } from '../lib/discard';
import type { ProjectTag } from '../lib/projects';
import { cardAction, cardBadges, cardFacts, cardTone } from '../lib/board';
import { suggestedReplies } from '../lib/suggested-replies';
import { ActButton } from './act-button';
import { AutoNote } from './auto-controls';
import { ConfirmButton } from './confirm-button';
import { ProjectPill } from './project-pill';
import { serverApi } from './server-api';
import { SuggestedReplies, useReplySending } from './suggested-replies';
import type { ServerAction } from './use-server-action';

/** The server call behind each tile's quick action. */
const QUICK_CALLS = {
  ready: (id: string) => serverApi.moveToReady(id),
  approve: (id: string) => serverApi.approve(id),
  kill: (id: string) => serverApi.kill(id),
  merge: (id: string) => serverApi.mergePullRequest(id),
};

interface TileProps {
  readonly card: CardTileView;
  /** The card's project, when it has one: the tile takes a tint of its colour and a pill with its name. */
  readonly project: ProjectTag | undefined;
  readonly selected: boolean;
  readonly now: Date;
  readonly onSelect: (id: string) => void;
  /** Runs the tile's quick action; shared with the page, so a second click waits for the first call. */
  readonly server: ServerAction;
}

/**
 * One card in the list: why it waits, what it is doing, its chain, and its one quick action. A card waiting on the
 * user shows its first suggested replies in place of that action, so it can be answered from the list.
 */
export function BoardTile({ card, project, selected, now, onSelect, server }: TileProps): ReactElement {
  const tone = cardTone(card);
  return (
    <article
      className={`tile${tone ? ` tone-${tone}` : ''}${selected ? ' selected' : ''}${project ? ' tinted' : ''}`}
      style={project ? ({ '--pc': project.color } as CSSProperties) : undefined}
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
        {project !== undefined && <ProjectPill tag={project} className="tile-project" />}
      </div>
      <h3 className="tile-title">{card.title}</h3>
      {card.review && <p className="tile-why">{card.review.summary}</p>}
      <AutoNote card={card} server={server} />
      {card.now !== undefined && card.column === 'running' && <p className="tile-now">{card.now}</p>}
      <div className="tile-foot">
        <ChainPips chain={card.chain} />
        <span className="tile-facts">{cardFacts(card, now)}</span>
      </div>
      <SuggestedReplies card={card} compact />
      <TileActions card={card} server={server} />
    </article>
  );
}

/**
 * The tile's quick action, Discard on a failed task, Archive and Delete once the card is Done, and Delete while it
 * waits in Backlog. A card
 * with suggested replies shows those in place of the quick action, and none while one of them is being sent.
 */
function TileActions({ card, server }: { readonly card: CardTileView; readonly server: ServerAction }) {
  const sending = useReplySending(card.id);
  if (sending) return null;
  const action = suggestedReplies(card).length > 0 ? ({ kind: 'none' } as const) : cardAction(card);
  if (action.kind === 'none' && !canDelete(card) && !canDiscard(card)) return null;
  return (
    <div className="tile-actions">
      {action.kind !== 'none' && (
        <ActButton
          server={server}
          id={`${action.kind}:${card.id}`}
          label={action.label}
          busyLabel={action.busyLabel}
          className={action.kind === 'kill' ? 'danger' : 'primary'}
          toast={action.toast}
          call={() => QUICK_CALLS[action.kind](card.id)}
        />
      )}
      <EndButtons card={card} server={server} />
    </div>
  );
}

/** Discard while the card waits on a failed task; Archive and Delete once it is Done; Delete in Backlog. */
function EndButtons({ card, server }: { readonly card: CardTileView; readonly server: ServerAction }) {
  if (canDiscard(card)) return <DiscardButton card={card} server={server} />;
  if (canPutAway(card)) return <PutAwayButtons card={card} server={server} />;
  return canDelete(card) ? <DeleteButton card={card} server={server} /> : null;
}

/** Archive and Delete on a Done card. Delete asks first, since nothing brings the card back. */
export function PutAwayButtons(props: {
  readonly card: CardTileView;
  readonly server: ServerAction;
  /** Restore in place of Archive, for a card already archived. */
  readonly archived?: boolean;
}): ReactElement {
  const { card, server, archived = false } = props;
  return (
    <>
      <ActButton
        server={server}
        id={`archive:${card.id}`}
        label={archived ? 'Restore' : 'Archive'}
        busyLabel={archived ? 'Restoring…' : 'Archiving…'}
        toast={archived ? 'Restored to the Board' : 'Archived'}
        call={() => serverApi.archive(card.id, !archived)}
        undo={{
          call: () => serverApi.archive(card.id, archived),
          toast: archived ? 'Archived again' : 'Back on the Board',
        }}
      />
      <DeleteButton card={card} server={server} />
    </>
  );
}

/**
 * Discard, after one confirm, on a card waiting on a failed task: nothing more runs, nothing is pushed, and the card
 * moves to Done, from where it can be archived or deleted.
 */
export function DiscardButton(props: {
  readonly card: Pick<CardSummaryView, 'id' | 'title' | 'work'>;
  readonly server: ServerAction;
}): ReactElement {
  const { card, server } = props;
  return (
    <ConfirmButton
      label="Discard"
      ask={discardQuestion(card)}
      busy={server.busy}
      onYes={() => {
        server.act(() => serverApi.discard(card.id), { key: `discard:${card.id}`, toast: 'Discarded: moved to Done' });
      }}
    />
  );
}

/** Delete, after one confirm, on a Done or Backlog card. There is no Undo: nothing brings the card back. */
export function DeleteButton(props: {
  readonly card: Pick<CardTileView, 'id' | 'pullRequestUrl' | 'pullRequestMerged'> &
    Pick<CardSummaryView, 'title' | 'column' | 'work'>;
  readonly server: ServerAction;
  /** Runs once the card is deleted, such as leaving its page. */
  readonly done?: () => void;
}): ReactElement {
  const { card, server, done } = props;
  return (
    <ConfirmButton
      label="Delete"
      ask={deleteQuestion(card)}
      busy={server.busy}
      onYes={() => {
        server.act(() => serverApi.deleteCard(card.id), {
          key: `delete:${card.id}`,
          toast: 'Deleted for good',
          ...(done === undefined ? {} : { done }),
        });
      }}
    />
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
