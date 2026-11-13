'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import type { CardSummaryView } from '@agent-board/events';
import { canMoveToReady, groupCardsByColumn } from '../lib/board';
import { BOARD_COLUMNS } from '../lib/board-columns';
import { serverApi } from './server-api';

const REFRESH_MS = 2000;

/** The board: every card in its column, refreshed every two seconds. */
export function BoardView(): ReactElement {
  const [cards, setCards] = useState<CardSummaryView[]>([]);
  const [error, setError] = useState<string>();

  const refresh = useCallback(() => {
    serverApi.board().then(setCards, (e: unknown) => {
      setError(String(e));
    });
  }, []);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    return () => {
      clearInterval(timer);
    };
  }, [refresh]);

  const act = (action: Promise<unknown>) => {
    setError(undefined);
    action.then(refresh, (e: unknown) => {
      setError(String(e));
    });
  };

  const groups = groupCardsByColumn(cards);
  return (
    <>
      <NewCardForm
        onCreate={(input) => {
          act(serverApi.createCard(input));
        }}
      />
      {error && <p className="error">{error}</p>}
      <main className="board">
        {BOARD_COLUMNS.map((column) => (
          <Column
            key={column.id}
            label={column.label}
            cards={groups[column.id]}
            onReady={(id) => {
              act(serverApi.moveToReady(id));
            }}
          />
        ))}
      </main>
    </>
  );
}

interface ColumnProps {
  readonly label: string;
  readonly cards: readonly CardSummaryView[];
  readonly onReady: (id: string) => void;
}

function Column({ label, cards, onReady }: ColumnProps): ReactElement {
  return (
    <section className="column" aria-label={label}>
      <h2>{label}</h2>
      {cards.map((card) => (
        <article key={card.id} className="card">
          <Link href={`/cards/${card.id}`}>{card.title}</Link>
          {canMoveToReady(card) && (
            <button
              type="button"
              onClick={() => {
                onReady(card.id);
              }}
            >
              Move to Ready
            </button>
          )}
        </article>
      ))}
    </section>
  );
}

function NewCardForm({ onCreate }: { onCreate: (input: { title: string; goal: string }) => void }): ReactElement {
  const [title, setTitle] = useState('');
  const [goal, setGoal] = useState('');
  return (
    <form
      className="new-card"
      onSubmit={(event) => {
        event.preventDefault();
        onCreate({ title, goal });
        setTitle('');
        setGoal('');
      }}
    >
      <input
        aria-label="Title"
        placeholder="Card title"
        value={title}
        onChange={(e) => {
          setTitle(e.target.value);
        }}
        required
      />
      <textarea
        aria-label="Goal"
        placeholder="What should the agent do?"
        value={goal}
        onChange={(e) => {
          setGoal(e.target.value);
        }}
        required
      />
      <button type="submit">Add to Backlog</button>
    </form>
  );
}
