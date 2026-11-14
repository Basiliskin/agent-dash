'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactElement } from 'react';
import type { CardDetailView, LiveItem, ProposalView, SessionLineView, TaskView } from '@agent-board/events';
import { columnLabel } from '../lib/board-columns';
import {
  applyLiveItem,
  controlActions,
  failureText,
  lessonLabel,
  reviewActions,
  visibleLines,
  workPlace,
} from '../lib/card-detail';
import { cardVersion } from '../lib/card-files';
import { ReplayView } from './replay-view';
import { serverApi } from './server-api';
import { SessionLine } from './session-line';
import { TraceView } from './trace-view';
import { WorkFiles } from './work-files';

/** One card: its goal, its chain of tasks, how it got here, and every step the agents take, live. */
export function CardView({ id }: { id: string }): ReactElement {
  const [card, setCard] = useState<CardDetailView>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    const load = () => {
      serverApi.card(id).then(setCard, (e: unknown) => {
        setError(String(e));
      });
    };
    const source = new EventSource(serverApi.liveUrl(id));
    source.onmessage = (message: MessageEvent<string>) => {
      const item = JSON.parse(message.data) as LiveItem;
      setCard((current) => (current ? applyLiveItem(current, item).card : current));
      if (item.type === 'card_changed') load();
    };
    load();
    return () => {
      source.close();
    };
  }, [id]);

  if (error) return <p className="error">{error}</p>;
  if (!card) return <p>Loading…</p>;
  return (
    <main className="card-page">
      <Link href="/">← Board</Link>
      <h1>{card.title}</h1>
      <p className="column-tag">{columnLabel(card.column)}</p>
      <p className="goal">{card.goal}</p>
      <ScheduleMark schedule={card.schedule} />
      <IssueMark card={card} />
      {card.webhook !== undefined && <p className="hint">Made by webhook {card.webhook}</p>}
      <WorkPlace card={card} />
      {card.work === 'general' && <WorkFiles id={card.id} version={cardVersion(card)} />}
      {card.pullRequestUrl && (
        <p>
          Pull request: <a href={card.pullRequestUrl}>{card.pullRequestUrl}</a>
        </p>
      )}
      {card.tasks.map((task, i) => (
        <TaskPanel key={task.id} task={task} position={i + 1} />
      ))}
      <ControlPanel card={card} />
      <ReviewPanel card={card} />
      <TraceView id={card.id} version={cardVersion(card)} />
      <ReplayView card={card} />
      <Session lines={card.sessionLines} />
    </main>
  );
}

/** Runs one server call at a time, keeping its error to show. */
function useServerAction(onDone: () => void): {
  busy: boolean;
  error?: string;
  act: (action: () => Promise<unknown>) => void;
} {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const act = (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    action()
      .then(onDone, (e: unknown) => {
        setError(String(e));
      })
      .finally(() => {
        setBusy(false);
      });
  };
  return { busy, ...(error === undefined ? {} : { error }), act };
}

/** Pause, resume or kill the card's task while it runs. Pausing frees its slot; killing sends the card to review. */
function ControlPanel({ card }: { card: CardDetailView }): ReactElement | null {
  const { busy, error, act } = useServerAction(() => undefined);
  const { canPause, canResume, canKill, note } = controlActions(card);
  if (!canKill) return null;
  return (
    <section className="control">
      {canPause && (
        <button
          disabled={busy}
          onClick={() => {
            act(() => serverApi.pause(card.id));
          }}
        >
          Pause
        </button>
      )}
      {canResume && (
        <button
          disabled={busy}
          onClick={() => {
            act(() => serverApi.resume(card.id));
          }}
        >
          Resume
        </button>
      )}
      <button
        disabled={busy}
        onClick={() => {
          act(() => serverApi.kill(card.id));
        }}
      >
        Kill
      </button>
      {note && <span className="note">{note}</span>}
      {error && <p className="error">{error}</p>}
    </section>
  );
}

/** Approve or reject a card in Needs review. The server does the work and the live feed shows the result. */
function ReviewPanel({ card }: { card: CardDetailView }): ReactElement | null {
  const [comment, setComment] = useState('');
  const [lesson, setLesson] = useState(false);
  const { busy, error, act } = useServerAction(() => {
    setComment('');
    setLesson(false);
  });
  const { canApprove, canReject, approveLabel } = reviewActions(card);
  if (!canReject) return null;
  return (
    <section className="review">
      <h2>Review</h2>
      {card.proposal && <Proposal proposal={card.proposal} />}
      <textarea
        placeholder="What should the agent change?"
        value={comment}
        onChange={(e) => {
          setComment(e.target.value);
        }}
      />
      <LessonBox label={lessonLabel(card)} checked={lesson} onChange={setLesson} />
      <div className="review-buttons">
        <button
          disabled={busy || comment.trim() === ''}
          onClick={() => {
            act(() => serverApi.reject(card.id, comment, lesson));
          }}
        >
          Reject with comment
        </button>
        {canApprove && (
          <button
            disabled={busy}
            onClick={() => {
              act(() => serverApi.approve(card.id));
            }}
          >
            {approveLabel}
          </button>
        )}
      </div>
      {error && <p className="error">{error}</p>}
    </section>
  );
}

interface LessonBoxProps {
  label: string | undefined;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

/** Ticked, the rejection also asks for a lesson: a proposed change to the agent's instructions. */
function LessonBox({ label, checked, onChange }: LessonBoxProps): ReactElement | null {
  if (label === undefined) return null;
  return (
    <label className="lesson-box">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => {
          onChange(e.target.checked);
        }}
      />
      {label}
    </label>
  );
}

/** The plan edits a task proposed: approving applies them, rejecting drops them and sends the comment back. */
function Proposal({ proposal }: { proposal: ProposalView }): ReactElement {
  return (
    <div className="proposal">
      <p>{proposal.agent} proposes changing the chain:</p>
      <ol>
        {proposal.edits.map((edit, i) => (
          <li key={i}>
            {edit.description}
            <span className="reason"> — {edit.reason}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Session({ lines }: { lines: readonly SessionLineView[] }): ReactElement {
  const [showBackground, setShowBackground] = useState(false);
  return (
    <>
      <h2>Session</h2>
      <label className="toggle">
        <input
          type="checkbox"
          checked={showBackground}
          onChange={(e) => {
            setShowBackground(e.target.checked);
          }}
        />
        Show background lines
      </label>
      <ol className="session">
        {visibleLines(lines, showBackground).map((line) => (
          <SessionLine key={line.id} line={line} />
        ))}
      </ol>
    </>
  );
}

function TaskPanel({ task, position }: { task: TaskView; position: number }): ReactElement {
  return (
    <section className={`task ${task.status}`}>
      <h2>
        {position}. {task.agent}: {task.title} ({task.status})
      </h2>
      {task.branch && (
        <p>
          Branch: <code>{task.branch}</code>
        </p>
      )}
      {task.failure && <p className="error">Failed: {failureText(task.failure)}</p>}
      {task.handoffNote && (
        <dl className="handoff">
          <dt>Done</dt>
          <dd>{task.handoffNote.done}</dd>
          <dt>Found</dt>
          <dd>{task.handoffNote.found}</dd>
          <dt>Left</dt>
          <dd>{task.handoffNote.left}</dd>
          <dt>Risks</dt>
          <dd>{task.handoffNote.risks}</dd>
        </dl>
      )}
    </section>
  );
}

/** The GitHub issue the card came from, if it did. */
function IssueMark({ card }: { card: CardDetailView }): ReactElement | null {
  if (card.issue === undefined) return null;
  return (
    <p className="hint">
      From issue <a href={card.issue.url}>#{card.issue.number}</a>
    </p>
  );
}

/** Which schedule made the card, if one did. */
function ScheduleMark({ schedule }: { schedule: string | undefined }): ReactElement | null {
  if (schedule === undefined) return null;
  return (
    <p className="hint">
      Made by schedule <Link href="/schedules">{schedule}</Link>
    </p>
  );
}

function WorkPlace({ card }: { card: CardDetailView }): ReactElement | null {
  const place = workPlace(card);
  if (!place) return null;
  return (
    <p className="hint">
      {place.label}: <code>{place.path}</code>
      {card.folder !== undefined && card.column === 'backlog' && ' (drop input files here before it runs)'}
    </p>
  );
}
