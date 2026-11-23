'use client';

import { useEffect, useState, type ReactElement } from 'react';
import type { CardDetailView, PullRequestView } from '@agent-board/events';
import { autoMergeAnswer } from '../lib/auto';
import { canMerge } from '../lib/board';
import {
  canUpdate,
  mergeBlocked,
  pullRequestLine,
  shouldAskAgain,
  updateLabel,
  updateMessage,
} from '../lib/pull-request';
import { ActButton } from './act-button';
import { serverApi } from './server-api';
import { useShell } from './shell-data';
import type { ServerAction } from './use-server-action';

/** GitHub works out whether a pull request merges in the background; this is how long to wait before asking again. */
const ASK_AGAIN_MS = 3000;

/**
 * The pull request as GitHub sees it, read again after each update, while GitHub is still working it out, and whenever
 * Auto's answer about merging it changes, so the line never contradicts what Auto says beside it.
 */
function usePullRequest(card: CardDetailView): { pr?: PullRequestView; error?: string; reread: () => void } {
  const [pr, setPr] = useState<PullRequestView>();
  const [error, setError] = useState<string>();
  const [reads, setReads] = useState(0);
  const open = canMerge(card);
  const answer = autoMergeAnswer(useShell().cards?.find((tile) => tile.id === card.id)?.auto);
  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    serverApi.pullRequest(card.id).then(
      (view) => {
        if (!live) return;
        setPr(view);
        setError(undefined);
      },
      (e: unknown) => {
        if (live) setError(e instanceof Error ? e.message : String(e));
      },
    );
    return () => {
      live = false;
    };
  }, [card.id, open, reads, answer]);
  useEffect(() => {
    if (!shouldAskAgain(pr)) return undefined;
    const timer = setTimeout(() => {
      setReads((n) => n + 1);
    }, ASK_AGAIN_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [pr]);
  return {
    ...(pr === undefined ? {} : { pr }),
    ...(error === undefined ? {} : { error }),
    reread: () => {
      setReads((n) => n + 1);
    },
  };
}

/**
 * A Done card's open pull request: whether GitHub can merge it, Merge PR, and Update from its base. Merge PR is off
 * while it conflicts; updating merges the base in, or sends the card back to an agent to resolve the conflicts.
 */
export function PullRequestActions({
  card,
  server,
}: {
  card: CardDetailView;
  server: ServerAction;
}): ReactElement | null {
  const { pr, error, reread } = usePullRequest(card);
  const [note, setNote] = useState<string>();
  if (!canMerge(card)) return null;
  const line = pullRequestLine(pr);
  return (
    <div className="pull-request-actions">
      <p className={`pr-status tone-${error === undefined ? line.tone : 'bad'}`}>
        {error === undefined ? line.text : `Could not read the pull request: ${error}`}
      </p>
      <div className="pr-buttons">
        <ActButton
          server={server}
          id={`merge:${card.id}`}
          label="Merge PR"
          busyLabel="Merging…"
          toast="Pull request merged"
          className="primary"
          disabled={mergeBlocked(pr)}
          call={() => serverApi.mergePullRequest(card.id)}
        />
        {canUpdate(pr) && (
          <ActButton
            server={server}
            id={`update:${card.id}`}
            label={updateLabel(pr)}
            busyLabel="Updating…"
            call={() =>
              serverApi.updateBranch(card.id).then((update) => {
                setNote(updateMessage(update));
              })
            }
            done={reread}
          />
        )}
      </div>
      {note !== undefined && <p className="pr-note">{note}</p>}
    </div>
  );
}
