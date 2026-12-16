'use client';

import { useState, type ChangeEvent, type ReactElement } from 'react';
import type { RestorePreviewView, RestoreResultView } from '@agent-board/events';
import { readBackupText, restoreDraft, restoreTakes, type RestoreDraft } from '../../lib/backup';
import { ActButton } from '../act-button';
import { serverApi } from '../server-api';
import { useServerAction, type ServerAction } from '../use-server-action';
import { RestoreTable } from './restore-table';

/** A picked backup file and what restoring it would do. */
interface Opened {
  readonly name: string;
  readonly file: unknown;
  readonly preview: RestorePreviewView;
  /** The passphrase that opened its secrets, empty while they are locked. */
  readonly passphrase: string;
}

/** Picks a backup file, shows what restoring it would do, and restores what the user takes. */
export function RestoreBackup(): ReactElement {
  const [opened, setOpened] = useState<Opened>();
  const [result, setResult] = useState<RestoreResultView>();
  const [error, setError] = useState<string>();
  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const chosen = e.target.files?.[0];
    e.target.value = '';
    if (!chosen) return;
    setResult(undefined);
    const read = readBackupText(await chosen.text());
    if ('error' in read) {
      setError(read.error);
      return;
    }
    setError(undefined);
    serverApi.previewRestore(read.file, '').then(
      (preview) => {
        setOpened({ name: chosen.name, file: read.file, preview, passphrase: '' });
      },
      (failure: unknown) => {
        setError(failure instanceof Error ? failure.message : String(failure));
      },
    );
  };
  return (
    <div className="backup-restore">
      <label className="backup-file">
        <span>Restore from a file…</span>
        <input type="file" accept=".json,application/json" onChange={(e) => void pick(e)} />
      </label>
      {error && <p className="error">{error}</p>}
      {opened && (
        <RestorePanel
          key={`${opened.name}:${opened.preview.secrets}`}
          opened={opened}
          reopen={setOpened}
          done={(restored) => {
            setResult(restored);
            setOpened(undefined);
          }}
        />
      )}
      {result && <RestoreResult result={result} />}
    </div>
  );
}

interface PanelProps {
  readonly opened: Opened;
  readonly reopen: (opened: Opened | undefined) => void;
  readonly done: (result: RestoreResultView) => void;
}

function RestorePanel({ opened, reopen, done }: PanelProps): ReactElement {
  const [draft, setDraft] = useState<RestoreDraft>(() => restoreDraft(opened.preview));
  const server = useServerAction();
  const taken = restoreTakes(opened.preview, draft);
  return (
    <div className="backup-panel">
      <p>
        Restoring <b>{opened.name}</b>, made {opened.preview.madeAt.slice(0, 10)}. What has the same name on both boards
        is compared; pick the one to keep. Nothing here is deleted, and folders stay this Mac’s.
      </p>
      {opened.preview.secrets === 'locked' && <Unlock server={server} opened={opened} reopen={reopen} />}
      <RestoreTable preview={opened.preview} draft={draft} setDraft={setDraft} />
      <div className="backup-row">
        <ActButton
          server={server}
          id="restore"
          label={`Restore ${String(taken.length)} ${taken.length === 1 ? 'item' : 'items'}`}
          busyLabel="Restoring…"
          className="primary"
          disabled={taken.length === 0}
          call={async () => {
            done(await serverApi.restore(opened.file, opened.passphrase, taken));
          }}
        />
        <button
          type="button"
          onClick={() => {
            reopen(undefined);
          }}
        >
          Cancel
        </button>
      </div>
      {server.error && <p className="error">{server.error}</p>}
    </div>
  );
}

interface UnlockProps {
  readonly server: ServerAction;
  readonly opened: Opened;
  readonly reopen: (opened: Opened) => void;
}

/** The passphrase box that opens the backup's secrets, so they are listed too. */
function Unlock({ server, opened, reopen }: UnlockProps): ReactElement {
  const [passphrase, setPassphrase] = useState('');
  return (
    <div className="backup-row">
      <input
        type="password"
        placeholder="The backup’s passphrase"
        autoComplete="off"
        value={passphrase}
        onChange={(e) => {
          setPassphrase(e.target.value);
        }}
      />
      <ActButton
        server={server}
        id="unlock"
        label="Show its secrets"
        busyLabel="Opening…"
        disabled={passphrase === ''}
        call={async () => {
          reopen({ ...opened, passphrase, preview: await serverApi.previewRestore(opened.file, passphrase) });
        }}
      />
    </div>
  );
}

function RestoreResult({ result }: { readonly result: RestoreResultView }): ReactElement {
  const failed = result.failed.map((f) => `${f.name}: ${f.reason}`);
  return (
    <div className="backup-panel">
      <p>
        <b>Restored:</b> {result.restored.length === 0 ? 'nothing' : result.restored.join(', ')}
      </p>
      <ResultList title="Not restored" lines={failed} />
      <ResultList title="Left for you" lines={result.todo} />
    </div>
  );
}

function ResultList({
  title,
  lines,
}: {
  readonly title: string;
  readonly lines: readonly string[];
}): ReactElement | null {
  if (lines.length === 0) return null;
  return (
    <>
      <p>
        <b>{title}</b>
      </p>
      <ul>
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </>
  );
}
