'use client';

import type { ReactElement } from 'react';

interface ReviewCommentProps {
  readonly placeholder: string;
  readonly comment: string;
  readonly onComment: (comment: string) => void;
  /** The lesson box's label, naming the agent; no box when there is no agent to teach. */
  readonly lessonLabel: string | undefined;
  readonly lesson: boolean;
  readonly onLesson: (lesson: boolean) => void;
}

/** The comment that sends a card back, and the box that also asks for a lesson: a change to the agent's instructions. */
export function ReviewComment(props: ReviewCommentProps): ReactElement {
  return (
    <>
      <textarea
        aria-label="Comment"
        rows={3}
        placeholder={props.placeholder}
        value={props.comment}
        onChange={(e) => {
          props.onComment(e.target.value);
        }}
      />
      {props.lessonLabel !== undefined && (
        <label className="lesson-box">
          <input
            type="checkbox"
            checked={props.lesson}
            onChange={(e) => {
              props.onLesson(e.target.checked);
            }}
          />
          {props.lessonLabel}
        </label>
      )}
    </>
  );
}
