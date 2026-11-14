'use client';

import Link from 'next/link';
import { useState, type ReactElement } from 'react';
import type { LessonView } from '@agent-board/events';
import { ACTION_LABELS, lessonActions, lessonSummary, lineDiff, type LessonAction } from '../../lib/lessons';
import { serverApi } from '../server-api';

/**
 * One lesson: the rejection comment and its card, what the drafting session said, the diff to role.md, and the
 * user's choices. The server decides; a refused accept shows its reason and offers to draft again.
 */
export function LessonCard({ lesson, onChange }: { lesson: LessonView; onChange: () => void }): ReactElement {
  const [error, setError] = useState<string>();
  const [acceptRefused, setAcceptRefused] = useState(false);
  const summary = lessonSummary(lesson);
  const act = (action: LessonAction) => {
    setError(undefined);
    serverApi.lessonAction(lesson.id, action === 'dismiss' ? 'discard' : action).then(
      () => {
        setAcceptRefused(false);
        onChange();
      },
      (e: unknown) => {
        setError(e instanceof Error ? e.message : String(e));
        if (action === 'accept') setAcceptRefused(true);
      },
    );
  };
  return (
    <article className={`lesson ${lesson.status}`}>
      <p className="lesson-comment">“{lesson.comment}”</p>
      <p className="hint">
        From <Link href={`/cards/${lesson.cardId}`}>{lesson.cardTitle || 'a card'}</Link>
        {summary.lines && <> · {summary.lines}</>}
        {summary.cost && <> · {summary.cost}</>}
      </p>
      <p>{summary.said}</p>
      {summary.note && <p className="hint">Note: {summary.note}</p>}
      {lesson.draft?.kind === 'proposed' && <RoleDiff before={lesson.draft.baseRole} after={lesson.draft.role} />}
      {error && <p className="error">{error}</p>}
      <div className="lesson-actions">
        {lessonActions(lesson, acceptRefused).map((action) => (
          <button
            key={action}
            type="button"
            onClick={() => {
              act(action);
            }}
          >
            {ACTION_LABELS[action]}
          </button>
        ))}
      </div>
    </article>
  );
}

function RoleDiff({ before, after }: { before: string; after: string }): ReactElement {
  return (
    <pre className="role-diff">
      {lineDiff(before, after).map((line, i) => (
        <span key={i} className={`diff-${line.kind}`}>
          {MARKS[line.kind]} {line.text}
          {'\n'}
        </span>
      ))}
    </pre>
  );
}

const MARKS = { same: ' ', added: '+', removed: '-' } as const;
