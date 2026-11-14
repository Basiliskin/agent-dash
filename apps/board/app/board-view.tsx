'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import type { AgentView, CapacityView, CardSummaryView, LessonView, TemplateView } from '@agent-board/events';
import { canMoveToReady, chainLine, groupCardsByColumn, waitingNote, workMark } from '../lib/board';
import { BOARD_COLUMNS } from '../lib/board-columns';
import { capacityLine } from '../lib/capacity';
import { flagLabel } from '../lib/fleet';
import { lessonsToReview } from '../lib/lessons';
import { WORK_CHOICES, chainChoices, newCardInput, type NewCardInput } from '../lib/new-card';
import { serverApi } from './server-api';
import { useAlerts } from './use-alerts';
import { usePolling, useServerError } from './use-polling';

/** The cards, capacity and lessons, refreshed every two seconds, and the agents and templates, read once. */
function useBoardData() {
  const [cards, setCards] = useState<CardSummaryView[]>();
  const [capacity, setCapacity] = useState<CapacityView>();
  const [lessons, setLessons] = useState<LessonView[]>();
  const [agents, setAgents] = useState<AgentView[]>([]);
  const [templates, setTemplates] = useState<TemplateView[]>([]);
  const { error, fail, clear } = useServerError();

  const refresh = useCallback(() => {
    serverApi.board().then(setCards, fail);
    serverApi.capacity().then(setCapacity, fail);
    serverApi.lessons().then(setLessons, fail);
  }, [fail]);

  useEffect(() => {
    serverApi.agents().then(setAgents, fail);
    serverApi.templates().then(setTemplates, fail);
  }, [fail]);
  usePolling(refresh);

  const act = (action: Promise<unknown>) => {
    clear();
    action.then(refresh, fail);
  };
  return { cards, capacity, lessons, agents, templates, error, act };
}

/** The board: every card in its column, how many run, and a form for new cards. */
export function BoardView(): ReactElement {
  const { cards, capacity, lessons, agents, templates, error, act } = useBoardData();
  const groups = groupCardsByColumn(cards ?? []);
  const alertsButton = useAlerts(cards, lessons);
  const toReview = lessonsToReview(lessons ?? []);
  return (
    <>
      <nav className="top-nav">
        <Link href="/fleet">Fleet</Link>
        <Link href="/agents">Agents</Link>
        <Link href="/schedules">Schedules</Link>
        {toReview && (
          <Link href="/agents" className="to-review">
            {toReview}
          </Link>
        )}
        {capacity && <span className="capacity">{capacityLine(capacity)}</span>}
        {alertsButton}
      </nav>
      <NewCardForm
        agents={agents}
        templates={templates}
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
          <span className="card-agent">{chainLine(card.chain)}</span>
          {workMark(card) && <span className="badge general">{workMark(card)}</span>}
          {waitingNote(card) && <span className="waiting">{waitingNote(card)}</span>}
          {flagLabel(card.flag) && <span className={`badge ${card.flag ?? ''}`}>{flagLabel(card.flag)}</span>}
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
  readonly templates: readonly TemplateView[];
  readonly onCreate: (input: NewCardInput) => void;
}

function NewCardForm({ agents, templates, onCreate }: NewCardFormProps): ReactElement {
  const [title, setTitle] = useState('');
  const [goal, setGoal] = useState('');
  const [choice, setChoice] = useState('agent:builder');
  const [work, setWork] = useState<string>('repo');
  return (
    <form
      className="new-card"
      onSubmit={(event) => {
        event.preventDefault();
        onCreate(newCardInput(title, goal, choice, work === 'general'));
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
      <ChoiceSelect label="Chain" value={choice} onChange={setChoice} options={chainChoices(templates, agents)} />
      <ChoiceSelect label="Work" value={work} onChange={setWork} options={WORK_CHOICES} />
      <button type="submit">Add to Backlog</button>
    </form>
  );
}

interface ChoiceSelectProps {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly options: readonly { readonly value: string; readonly label: string; readonly hint?: string }[];
}

function ChoiceSelect({ label, value, onChange, options }: ChoiceSelectProps): ReactElement {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => {
        onChange(e.target.value);
      }}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value} title={o.hint}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
