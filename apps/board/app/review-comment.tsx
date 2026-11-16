'use client';

import type { ReactElement } from 'react';
import type { SendBackDraft } from '@agent-board/events';
import { removePlaceholder } from '../lib/attachments';
import { AttachableTextarea, AttachmentTray, type AttachmentDraft } from './attachments';
import { SendBackDraftNote } from './send-back-draft';

interface ReviewCommentProps {
  readonly placeholder: string;
  readonly comment: string;
  readonly onComment: (comment: string) => void;
  /** The lesson box's label, naming the agent; no box when there is no agent to teach. */
  readonly lessonLabel: string | undefined;
  readonly lesson: boolean;
  readonly onLesson: (lesson: boolean) => void;
  /** Files pasted, dropped or picked for the comment. */
  readonly draft: AttachmentDraft;
  /** The comment the server is writing or wrote for the failed task the card waits on. */
  readonly sendBackDraft: SendBackDraft | undefined;
}

/**
 * The comment that sends a card back, with any files for the agent, and the box that also asks for a lesson: a change
 * to the agent's instructions.
 */
export function ReviewComment(props: ReviewCommentProps): ReactElement {
  return (
    <>
      <AttachableTextarea
        aria-label="Comment"
        rows={3}
        placeholder={props.placeholder}
        value={props.comment}
        onChange={props.onComment}
        draft={props.draft}
      />
      <SendBackDraftNote draft={props.sendBackDraft} comment={props.comment} onComment={props.onComment} />
      <AttachmentTray
        draft={props.draft}
        onRemoved={(attachment) => {
          props.onComment(removePlaceholder(props.comment, attachment));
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
