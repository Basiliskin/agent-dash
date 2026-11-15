'use client';

import Link from 'next/link';
import { useState, type ReactElement } from 'react';
import type { LessonView } from '@agent-board/events';
import { LESSON_STATE, diffCounts, focusedDiff, type Hunk } from '../../lib/agents-page';
import {
  ACTION_LABELS,
  BUSY_LABELS,
  lessonActions,
  lessonSummary,
  lineDiff,
  type LessonAction,
} from '../../lib/lessons';
import { serverApi } from '../server-api';

interface LessonProps {
  readonly lesson: LessonView;
  readonly showAgent?: boolean;
  readonly onChange: () => void;
}

/**
 * One lesson: the comment that sent the card back, what the drafting session said, the change to role.md, and the
 * user's choices. The server decides; a refused accept shows its reason and offers to draft again.
 */
export function LessonCard({ lesson, showAgent = false, onChange }: LessonProps): ReactElement {
  const { error, acceptRefused, pending, act } = useLessonAction(lesson.id, onChange);
  const summary = lessonSummary(lesson);
  const state = LESSON_STATE[lesson.status];
  return (
    <article className="lesson-card">
      <header>
        <span className={`chip tone-${state.tone}`}>{state.label}</span>
        {showAgent && <b>{lesson.agent}</b>}
        <span className="dim">
          from <Link href={`/cards/${lesson.cardId}`}>{lesson.cardTitle || 'a card'}</Link>
          {summary.cost && <> · drafting cost {summary.cost}</>}
        </span>
      </header>
      <blockquote>“{lesson.comment}”</blockquote>
      <p className={lesson.status === 'draft_failed' ? 'error' : ''}>
        {summary.said}
        {summary.note && <span className="dim"> Note: {summary.note}</span>}
      </p>
      {lesson.draft?.kind === 'proposed' && <RoleDiff before={lesson.draft.baseRole} after={lesson.draft.role} />}
      {error && <p className="error">{error}</p>}
      <div className="lesson-buttons">
        {lessonActions(lesson, acceptRefused).map((action) => (
          <button
            key={action}
            type="button"
            className={action === 'accept' || action === 'redraft' ? 'primary' : ''}
            disabled={pending !== undefined}
            aria-busy={pending === action}
            onClick={() => {
              act(action);
            }}
          >
            {pending === action ? BUSY_LABELS[action] : ACTION_LABELS[action]}
          </button>
        ))}
      </div>
    </article>
  );
}

/** Sends the user's choice to the server; a refused accept keeps its reason and offers to draft again. */
function useLessonAction(id: string, onChange: () => void) {
  const [error, setError] = useState<string>();
  const [acceptRefused, setAcceptRefused] = useState(false);
  const [pending, setPending] = useState<LessonAction>();
  const act = (action: LessonAction) => {
    if (pending !== undefined) return;
    setPending(action);
    setError(undefined);
    serverApi
      .lessonAction(id, action === 'dismiss' ? 'discard' : action)
      .then(
        () => {
          setAcceptRefused(false);
          onChange();
        },
        (e: unknown) => {
          setError(e instanceof Error ? e.message : String(e));
          if (action === 'accept') setAcceptRefused(true);
        },
      )
      .finally(() => {
        setPending(undefined);
      });
  };
  return { error, acceptRefused, pending, act };
}

const MARKS = { same: ' ', added: '+', removed: '−' } as const;

/** The change to role.md: only the changed lines with a little around them, or the whole file on request. */
function RoleDiff({ before, after }: { readonly before: string; readonly after: string }): ReactElement {
  const [whole, setWhole] = useState(false);
  const focused = focusedDiff(before, after);
  const hunks: Hunk[] = whole ? lineDiff(before, after) : focused;
  const { added, removed } = diffCounts(focused);
  return (
    <div className="role-diff">
      <div className="role-diff-head">
        <span>
          role.md · <b className="added">+{added}</b> <b className="removed">−{removed}</b>
        </span>
        <button
          type="button"
          className="link"
          onClick={() => {
            setWhole(!whole);
          }}
        >
          {whole ? 'Only the changes' : 'Whole file'}
        </button>
      </div>
      <pre>
        {hunks.map((h, i) =>
          h.kind === 'gap' ? (
            <span key={i} className="gap">
              ⋯ {h.count} unchanged {h.count === 1 ? 'line' : 'lines'}
            </span>
          ) : (
            <span key={i} className={h.kind}>
              {MARKS[h.kind]} {h.text}
            </span>
          ),
        )}
      </pre>
    </div>
  );
}
