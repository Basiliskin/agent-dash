'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type ReactElement,
  type TextareaHTMLAttributes,
} from 'react';
import type { Attachment } from '@agent-board/events';
import {
  admit,
  attachmentUrl,
  chipText,
  insertPlaceholders,
  isImage,
  nextNumber,
  placeholder,
  toBase64,
  type AttachmentBody,
} from '../lib/attachments';
import { SERVER_URL } from './server-api';

/** A file waiting to go with a message, with a preview to show while it waits. */
interface HeldFile {
  readonly attachment: Attachment;
  readonly file: File;
  /** A local address for a picture's thumbnail. */
  readonly preview?: string;
}

/** Puts placeholders for added files into the text box the user last worked in. */
type Insert = (added: readonly Attachment[]) => void;

/** The files one message will carry, before it is sent. */
export interface AttachmentDraft {
  readonly held: readonly HeldFile[];
  /** Why a file was not attached, for each refused since the last add. */
  readonly notes: readonly string[];
  /** Adds what the limits allow and returns those, numbered after every number in use. */
  readonly add: (files: readonly File[]) => Attachment[];
  readonly remove: (attachment: Attachment) => void;
  readonly clear: () => void;
  /** The files as the server takes them. */
  readonly body: () => Promise<AttachmentBody[]>;
  /** Where the 📎 button's files go: the text box that last had focus. */
  readonly target: { current: Insert | undefined };
}

/** The files for one message; `used` are the card's attachments so far, whose numbers new ones count on from. */
export function useAttachmentDraft(used: readonly Attachment[] = []): AttachmentDraft {
  const [held, setHeld] = useState<readonly HeldFile[]>([]);
  const [notes, setNotes] = useState<readonly string[]>([]);
  const target = useRef<Insert | undefined>(undefined);
  const latest = useRef(held);
  latest.current = held;
  // Thumbnails are local addresses the browser keeps until they are let go.
  useEffect(
    () => () => {
      latest.current.forEach(release);
    },
    [],
  );
  const add = (files: readonly File[]): Attachment[] => {
    const start = nextNumber([...used, ...held.map((h) => h.attachment)]);
    const { added, refused } = admit(files, held.length, start);
    setHeld([...held, ...added.map(heldFile)]);
    setNotes(refused);
    return added.map((a) => a.attachment);
  };
  return {
    held,
    notes,
    add,
    remove: (attachment) => {
      held.filter((h) => h.attachment.number === attachment.number).forEach(release);
      setHeld(held.filter((h) => h.attachment.number !== attachment.number));
    },
    clear: () => {
      held.forEach(release);
      setHeld([]);
      setNotes([]);
    },
    body: () => Promise.all(held.map(toBody)),
    target,
  };
}

function heldFile({ attachment, file }: { attachment: Attachment; file: File }): HeldFile {
  return { attachment, file, ...(isImage(attachment.mediaType) ? { preview: URL.createObjectURL(file) } : {}) };
}

function release(held: HeldFile): void {
  if (held.preview !== undefined) URL.revokeObjectURL(held.preview);
}

async function toBody({ attachment, file }: HeldFile): Promise<AttachmentBody> {
  const data = toBase64(new Uint8Array(await file.arrayBuffer()));
  return { number: attachment.number, name: attachment.name, mediaType: attachment.mediaType, data };
}

type AttachableTextareaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'> & {
  readonly draft: AttachmentDraft;
  readonly value: string;
  readonly onChange: (value: string) => void;
};

/** A text box that takes pasted and dropped files, putting `[image 1]` where the cursor is. */
export function AttachableTextarea({ draft, value, onChange, ...rest }: AttachableTextareaProps): ReactElement {
  const ref = useRef<HTMLTextAreaElement>(null);
  // The 📎 button calls this later, so it reads the text as it is then, not as it was when the box was focused.
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };
  const insert = useCallback<Insert>((added) => {
    const { value: text, onChange: change } = latest.current;
    const next = insertPlaceholders(text, ref.current?.selectionStart ?? text.length, added);
    change(next.text);
    requestAnimationFrame(() => ref.current?.setSelectionRange(next.cursor, next.cursor));
  }, []);
  // The first box is where the 📎 button's files go until another one is used.
  useEffect(() => {
    draft.target.current ??= insert;
  });
  const take = (files: FileList, event: ClipboardEvent | DragEvent): void => {
    if (files.length === 0) return;
    event.preventDefault();
    draft.target.current = insert;
    insert(draft.add([...files]));
  };
  return (
    <textarea
      {...rest}
      ref={ref}
      value={value}
      onChange={(e) => {
        onChange(e.target.value);
      }}
      onFocus={() => {
        draft.target.current = insert;
      }}
      onPaste={(e) => {
        take(e.clipboardData.files, e);
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault();
      }}
      onDrop={(e) => {
        take(e.dataTransfer.files, e);
      }}
    />
  );
}

/**
 * The files waiting to go with the message, each removable, the 📎 button that picks more, and why any were
 * refused. `onRemoved` takes the removed file's placeholder out of the text.
 */
export function AttachmentTray({
  draft,
  onRemoved,
  disabled,
}: {
  readonly draft: AttachmentDraft;
  readonly onRemoved: (attachment: Attachment) => void;
  readonly disabled?: boolean;
}): ReactElement {
  return (
    <div className="attachment-tray">
      <ul className="attachments">
        {draft.held.map(({ attachment, preview }) => (
          <li key={attachment.number}>
            <FileFace attachment={attachment} src={preview} />
            <button
              type="button"
              className="attachment-remove"
              aria-label={`Remove ${attachment.name}`}
              onClick={() => {
                draft.remove(attachment);
                onRemoved(attachment);
              }}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
      <PickButton draft={draft} disabled={disabled === true} />
      {draft.notes.map((note) => (
        <p key={note} className="error">
          {note}
        </p>
      ))}
    </div>
  );
}

/**
 * The files waiting to go with the message as slim pills, each removable, and why any were refused; the 📎 button
 * sits elsewhere. `onRemoved` takes the removed file's placeholder out of the text.
 */
export function AttachmentPills({
  draft,
  onRemoved,
}: {
  readonly draft: AttachmentDraft;
  readonly onRemoved: (attachment: Attachment) => void;
}): ReactElement | null {
  if (draft.held.length === 0 && draft.notes.length === 0) return null;
  return (
    <div className="attachment-pills">
      {draft.held.map(({ attachment, preview }) => (
        <span key={attachment.number} className="attachment-pill" title={chipText(attachment)}>
          {preview === undefined ? <span aria-hidden="true">📄</span> : <img src={preview} alt="" />}
          {placeholder(attachment)} {attachment.name}
          <button
            type="button"
            aria-label={`Remove ${attachment.name}`}
            onClick={() => {
              draft.remove(attachment);
              onRemoved(attachment);
            }}
          >
            ×
          </button>
        </span>
      ))}
      {draft.notes.map((note) => (
        <p key={note} className="error">
          {note}
        </p>
      ))}
    </div>
  );
}

/** The 📎 button: the files it picks go where the cursor was in the text box last used. */
export function PickButton({
  draft,
  disabled,
}: {
  readonly draft: AttachmentDraft;
  readonly disabled: boolean;
}): ReactElement {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className="attach" disabled={disabled} onClick={() => input.current?.click()}>
        📎 Attach
      </button>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        aria-label="Attach files"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          draft.target.current?.(draft.add(files));
        }}
      />
    </>
  );
}

/** A picture as a thumbnail, any other file as a chip with its name and size, both labelled with their placeholder. */
function FileFace({ attachment, src }: { readonly attachment: Attachment; readonly src: string | undefined }) {
  const label = `${isImage(attachment.mediaType) ? 'image' : 'file'} ${String(attachment.number)}`;
  return (
    <span className="attachment" title={chipText(attachment)}>
      {src === undefined ? <span className="attachment-chip">{chipText(attachment)}</span> : <img src={src} alt="" />}
      <small>{label}</small>
    </span>
  );
}

/** A card's sent files: pictures open full size, other files download. Nothing when there are none. */
export function AttachmentList({
  cardId,
  attachments,
}: {
  readonly cardId: string;
  readonly attachments: readonly Attachment[] | undefined;
}): ReactElement | null {
  if (!attachments || attachments.length === 0) return null;
  return (
    <ul className="attachments">
      {attachments.map((attachment) => {
        const url = attachmentUrl(SERVER_URL, cardId, attachment);
        const image = isImage(attachment.mediaType);
        return (
          <li key={attachment.number}>
            <a href={url} target="_blank" rel="noreferrer" {...(image ? {} : { download: attachment.name })}>
              <FileFace attachment={attachment} src={image ? url : undefined} />
            </a>
          </li>
        );
      })}
    </ul>
  );
}
