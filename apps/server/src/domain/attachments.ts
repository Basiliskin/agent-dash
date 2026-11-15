import type { Attachment, BoardEvent, CardAttachment, TaskId } from '@agent-board/events';
import type { Card, Change } from './card.js';
import { DomainError } from './domain-error.js';

// Attachments: files the user adds to a card's goal, a send-back comment or answers, for the agents to read.

/** At most this many files go with one message. */
export const MAX_ATTACHMENTS = 10;

/** No file may be larger than this, in bytes: 10 MB. */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

type AttachingEvent = Extract<BoardEvent, { type: 'card.created' | 'card.rejected' | 'card.questions_answered' }>;

/**
 * Adds the message's files to the card and to the event that carries the message's text. Goal files belong to no
 * task; a send-back's go to the task it returns to, and answers' to the task that asked. Refuses more than
 * {@link MAX_ATTACHMENTS} files, one over {@link MAX_ATTACHMENT_BYTES}, or a number already used on the card.
 */
export function attach(change: Change, attachments: readonly Attachment[]): Change {
  if (attachments.length === 0) return change;
  checkAttachments(change.card, attachments);
  const index = change.events.findIndex(isAttaching);
  const event = change.events[index] as AttachingEvent | undefined;
  if (!event) throw new DomainError('Files can go only with a goal, a send-back comment or answers');
  const taskId = attachedTo(event);
  const added = attachments.map((a) => ({ ...a, ...(taskId === undefined ? {} : { taskId }) }));
  const events = change.events.map((e, i) => (i === index ? { ...e, attachments: [...attachments] } : e));
  return {
    ...change,
    card: { ...change.card, attachments: [...(change.card.attachments ?? []), ...added] },
    events,
  };
}

function isAttaching(event: BoardEvent): event is AttachingEvent {
  return event.type === 'card.created' || event.type === 'card.rejected' || event.type === 'card.questions_answered';
}

function attachedTo(event: AttachingEvent): TaskId | undefined {
  if (event.type === 'card.rejected') return event.returnedToTaskId;
  if (event.type === 'card.questions_answered') return event.taskId;
  return undefined;
}

function checkAttachments(card: Card, attachments: readonly Attachment[]): void {
  if (attachments.length > MAX_ATTACHMENTS) {
    throw new DomainError(`At most ${String(MAX_ATTACHMENTS)} files go with one message`);
  }
  const used = new Set((card.attachments ?? []).map((a) => a.number));
  const last = Math.max(0, ...used);
  for (const a of attachments) {
    if (a.name.trim() === '') throw new DomainError('An attached file needs a name');
    if (a.size > MAX_ATTACHMENT_BYTES) throw new DomainError(`${a.name} is over 10 MB`);
    if (!Number.isInteger(a.number) || a.number <= last || used.has(a.number)) {
      throw new DomainError(`${a.name} cannot be number ${String(a.number)} on this card`);
    }
    used.add(a.number);
  }
}

/** A picture's media type starts with "image/"; anything else is a file. */
export function isImage(attachment: Pick<Attachment, 'mediaType'>): boolean {
  return attachment.mediaType.startsWith('image/');
}

/** How the text points at an attachment: `[image 3]` or `[file 4]`. */
export function placeholder(attachment: Attachment): string {
  return `[${isImage(attachment) ? 'image' : 'file'} ${String(attachment.number)}]`;
}

/**
 * The name the file is kept under in the card's folder: its number, then its name with anything but letters,
 * digits, dots, dashes and underscores made a dash, so no name can reach outside the folder.
 */
export function attachmentFileName(attachment: Pick<Attachment, 'number' | 'name'>): string {
  const safe = attachment.name.replace(/[^A-Za-z0-9._-]+/g, '-').slice(-80);
  return `${String(attachment.number)}-${safe}`;
}

/** The files that came with the goal: every task of the card gets them. */
export function goalAttachments(card: Card): CardAttachment[] {
  return (card.attachments ?? []).filter((a) => a.taskId === undefined);
}

/**
 * The prompt's lines listing attachments with where each is kept, for the agent to open; none without any.
 * `folder` is the card's attachment folder.
 */
export function attachmentLines(attachments: readonly Attachment[], folder: string): string[] {
  if (attachments.length === 0) return [];
  return [
    '# Attachments',
    '',
    'The user attached these files, and the text above points at them by their labels. Open each one with your Read',
    'tool (it shows pictures too). They are read-only: copy one into your working folder only if the task needs it.',
    '',
    ...attachments.map((a) => `${placeholder(a)} ${a.name}: ${folder}/${attachmentFileName(a)}`),
    '',
  ];
}
