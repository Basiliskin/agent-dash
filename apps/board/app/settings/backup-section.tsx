'use client';

import { useState, type ReactElement } from 'react';
import type { BackupPicks } from '@agent-board/events';
import { BACKUP_PARTS, DEFAULT_PICKS, backupBlocked, backupFileName } from '../../lib/backup';
import { ActButton } from '../act-button';
import { serverApi } from '../server-api';
import { useServerAction } from '../use-server-action';
import { RestoreBackup } from './restore-backup';

/**
 * Backup and restore: tick the parts a backup holds and download it; pick a backup file to see, item by item, what
 * restoring it would add or replace, choose, and restore. Nothing on this board is deleted.
 */
export function BackupSection(): ReactElement {
  return (
    <section className="settings-backup">
      <h2>Backup and restore</h2>
      <p className="hint">
        A backup is a file of this board’s settings, to restore on another Mac. Agents, templates, tool servers,
        toolchains and services live in the board’s repo and move with it; cards stay here.
      </p>
      <MakeBackup />
      <RestoreBackup />
    </section>
  );
}

/** Downloads the file the server makes, named by its day. */
async function download(picks: BackupPicks, passphrase: string): Promise<void> {
  const file = await serverApi.backup(picks, picks.secrets ? passphrase : '');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }));
  link.download = backupFileName(file.madeAt);
  link.click();
  URL.revokeObjectURL(link.href);
}

function MakeBackup(): ReactElement {
  const [picks, setPicks] = useState<BackupPicks>(DEFAULT_PICKS);
  const [passphrase, setPassphrase] = useState('');
  const server = useServerAction();
  const blocked = backupBlocked(picks, passphrase);
  return (
    <div className="backup-make">
      <PartPicks picks={picks} setPicks={setPicks} />
      {picks.secrets && (
        <input
          type="password"
          className="backup-passphrase"
          placeholder="Passphrase, at least 10 characters"
          autoComplete="new-password"
          value={passphrase}
          onChange={(e) => {
            setPassphrase(e.target.value);
          }}
        />
      )}
      <div className="backup-row">
        <ActButton
          server={server}
          id="backup"
          label="Download backup"
          busyLabel="Making the backup…"
          className="primary"
          disabled={blocked !== undefined}
          call={() => download(picks, passphrase)}
          toast="Backup downloaded"
        />
        {blocked && <span className="dim">{blocked}</span>}
      </div>
      {server.error && <p className="error">{server.error}</p>}
    </div>
  );
}

interface PicksProps {
  readonly picks: BackupPicks;
  readonly setPicks: (change: (picks: BackupPicks) => BackupPicks) => void;
}

function PartPicks({ picks, setPicks }: PicksProps): ReactElement {
  return (
    <div className="backup-picks">
      {BACKUP_PARTS.map((part) => (
        <label key={part.key}>
          <input
            type="checkbox"
            checked={picks[part.key]}
            onChange={(e) => {
              setPicks((p) => ({ ...p, [part.key]: e.target.checked }));
            }}
          />
          <span>
            <b>{part.label}</b> <span className="dim">· {part.hint}</span>
          </span>
        </label>
      ))}
    </div>
  );
}
