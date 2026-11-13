'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import type { AgentView, CapacityView, CardSummaryView } from '@agent-board/events';
import { canMoveToReady, groupCardsByColumn, waitingNote } from '../lib/board';
import { BOARD_COLUMNS } from '../lib/board-columns';
import { capacityLine } from '../lib/capacity';
import { serverApi, type NewCardInput } from './server-api';

const REFRESH_MS = 2000;

/** The cards and capacity, refreshed every two seconds, and the agents, read once. */
function useBoardData() {
  const [cards, setCards] = useState<CardSummaryView[]>([]);
  const [capacity, setCapacity] = useState<CapacityView>();
  const [agents, setAgents] = useState<AgentView[]>([]);
  const [error, setError] = useState<string>();
  const fail = (e: unknown) => {
    setError(String(e));
  };

  const refresh = useCallback(() => {
    serverApi.board().then(setCards, fail);
    serverApi.capacity().then(setCapacity, fail);
  }, []);

  useEffect(() => {
    serverApi.agents().then(setAgents, fail);
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    return () => {
      clearInterval(timer);
    };
  }, [refresh]);

  const act = (action: Promise<unknown>) => {
    setError(undefined);
    action.then(refresh, fail);
  };
  return { cards, capacity, agents, error, act };
}

/** The board: every card in its column, how many run, and a form for new cards. */
export function BoardView(): ReactElement {
  const { cards, capacity, agents, error, act } = useBoardData();
  const groups = groupCardsByColumn(cards);
  return (
    <>
      <nav className="top-nav">
        <Link href="/agents">Agents</Link>
        {capacity && <span className="capacity">{capacityLine(capacity)}</span>}
      </nav>
      <NewCardForm
        agents={agents}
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
          <span className="card-agent">{card.agent}</span>
          {waitingNote(card) && <span className="waiting">{waitingNote(card)}</span>}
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

interface NewCardFormProps {
  readonly agents: readonly AgentView[];
  readonly onCreate: (input: NewCardInput) => void;
}

function NewCardForm({ agents, onCreate }: NewCardFormProps): ReactElement {
  const [title, setTitle] = useState('');
  const [goal, setGoal] = useState('');
  const [agent, setAgent] = useState('builder');
  return (
    <form
      className="new-card"
      onSubmit={(event) => {
        event.preventDefault();
        onCreate({ title, goal, agent });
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
      <select
        aria-label="Agent"
        value={agent}
        onChange={(e) => {
          setAgent(e.target.value);
        }}
      >
        {agents.map((a) => (
          <option key={a.name} value={a.name} title={a.summary}>
            {a.name}
          </option>
        ))}
      </select>
      <button type="submit">Add to Backlog</button>
    </form>
  );
}
