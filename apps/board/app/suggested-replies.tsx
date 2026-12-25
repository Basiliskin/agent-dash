'use client';

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import type { CardTileView } from '@agent-board/events';
import { TILE_REPLIES, UNDO_MS, suggestedReplies, type Reply, type ReplyCall } from '../lib/suggested-replies';
import { serverApi } from './server-api';
import { useShell } from './shell-data';
import { useToast } from './toast';

/** The same calls the card's own boxes and buttons make. */
function send(cardId: string, call: ReplyCall): Promise<unknown> {
  switch (call.kind) {
    case 'answer':
      return serverApi.answer(cardId, call.answers);
    case 'approve':
      return serverApi.approve(cardId, call.note);
    case 'finish_without_changes':
      return serverApi.finishWithoutChanges(cardId);
    case 'stop':
      return serverApi.stopAtCheckpoint(cardId, call.note);
    case 'send_back':
      return serverApi.reject(cardId, call.comment, false);
  }
}

interface Pending {
  readonly cardId: string;
  readonly title: string;
  readonly reply: Reply;
  /**
   * The undo time is over and the call is on its way. It stays so until the server answers and the board is read
   * again: an approval pushes and opens a pull request, which takes seconds, and the card's buttons must not come
   * back meanwhile.
   */
  readonly sending?: boolean;
}

interface Replies {
  /** The reply waiting to be sent for a card, during its few seconds to undo. */
  readonly pending: ReadonlyMap<string, Pending>;
  readonly queue: (pending: Pending) => void;
}

const RepliesContext = createContext<Replies | undefined>(undefined);

function useReplies(): Replies {
  const replies = useContext(RepliesContext);
  if (!replies) throw new Error('useReplies is used outside ReplyProvider');
  return replies;
}

/**
 * Holds each one-click reply for a few seconds before it reaches the server, with Undo, on every page: going to
 * another page does not drop it. Closing the board does, and then nothing was sent.
 */
export function ReplyProvider({ children }: { children: ReactNode }): ReactElement {
  const show = useToast();
  const { reload } = useShell();
  const [pending, setPending] = useState<ReadonlyMap<string, Pending>>(new Map());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const drop = useCallback((cardId: string) => {
    clearTimeout(timers.current.get(cardId));
    timers.current.delete(cardId);
    setPending((now) => new Map([...now].filter(([id]) => id !== cardId)));
  }, []);
  const queue = useCallback(
    (next: Pending) => {
      drop(next.cardId);
      setPending((now) => new Map(now).set(next.cardId, next));
      const timer = setTimeout(() => {
        timers.current.delete(next.cardId);
        setPending((now) => new Map(now).set(next.cardId, { ...next, sending: true }));
        send(next.cardId, next.reply.call)
          .then(
            async () => {
              await reload();
              show(next.reply.toast);
            },
            (e: unknown) => {
              show(`${next.title}: ${e instanceof Error ? e.message : String(e)}`, 'bad');
            },
          )
          .finally(() => {
            drop(next.cardId);
          });
      }, UNDO_MS);
      timers.current.set(next.cardId, timer);
    },
    [drop, reload, show],
  );
  const value = useMemo(() => ({ pending, queue }), [pending, queue]);
  return (
    <RepliesContext.Provider value={value}>
      {children}
      <UndoBar pending={pending} onUndo={drop} />
    </RepliesContext.Provider>
  );
}

/** One line for each reply waiting to be sent, with Undo, at the foot of every page. */
function UndoBar({
  pending,
  onUndo,
}: {
  readonly pending: ReadonlyMap<string, Pending>;
  readonly onUndo: (cardId: string) => void;
}): ReactElement {
  return (
    <div className="reply-undo" role="status" aria-live="polite">
      {[...pending.values()].map((p) => (
        <div key={p.cardId} className="toast">
          Sending {p.reply.tag.toLowerCase()} to <strong>{p.title}</strong>…
          {!p.sending && (
            <>
              {' '}
              <button
                type="button"
                className="link"
                onClick={() => {
                  onUndo(p.cardId);
                }}
              >
                Undo
              </button>
            </>
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * A one-click reply for the card is waiting or on its way. The card's own buttons stay off meanwhile: an approval
 * saves the card as Done before it has finished, and a Merge PR clicked then is refused by the server.
 */
export function useReplySending(cardId: string): boolean {
  return useReplies().pending.has(cardId);
}

interface SuggestedRepliesProps {
  readonly card: Pick<CardTileView, 'id' | 'title' | 'review' | 'work' | 'costUsd' | 'costLimitUsd' | 'pullRequestUrl'>;
  /** On a tile: only the first few, smaller, without where each came from. */
  readonly compact?: boolean;
}

/**
 * Whole replies the card can be sent with one click, the agent's first, then the board's for this kind of stop.
 * Each waits a few seconds to be undone before it is sent. Nothing when the card does not wait on the user.
 */
export function SuggestedReplies({ card, compact = false }: SuggestedRepliesProps): ReactElement | null {
  const { pending, queue } = useReplies();
  const waiting = pending.get(card.id);
  // Before the card's replies: an approval moves the card to Done, where it has none, while it is still sending.
  if (waiting) {
    return (
      <p className="replies-sending dim">
        {waiting.sending
          ? `Sending “${waiting.reply.text}”…`
          : `Sending “${waiting.reply.text}” in a few seconds; Undo is at the bottom of the page.`}
      </p>
    );
  }
  const all = suggestedReplies(card);
  if (all.length === 0) return null;
  const shown = compact ? all.slice(0, TILE_REPLIES) : all;
  return (
    <section className={`replies${compact ? ' compact' : ''}`} aria-label="Suggested replies">
      {!compact && <h3>Suggested replies</h3>}
      {shown.map((reply) => (
        <button
          key={`${reply.tag}:${reply.text}`}
          type="button"
          className={reply.recommended ? 'primary' : undefined}
          title={reply.text}
          onClick={(event: MouseEvent) => {
            event.stopPropagation();
            queue({ cardId: card.id, title: card.title, reply });
          }}
        >
          <span className="reply-tag">{reply.tag}</span>
          <span className="reply-text">{reply.text}</span>
          {!compact && <span className="reply-from">{reply.from === 'agent' ? 'agent' : 'board'}</span>}
        </button>
      ))}
    </section>
  );
}
