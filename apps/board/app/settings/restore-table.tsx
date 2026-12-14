'use client';

import type { ReactElement } from 'react';
import type { RestoreItemView, RestorePreviewView } from '@agent-board/events';
import { folderChip, restoreChoice, restoreGroups, type RestoreDraft } from '../../lib/backup';

type Choose = (key: string, change: { take?: boolean; folder?: string }) => void;

interface TableProps {
  readonly preview: RestorePreviewView;
  readonly draft: RestoreDraft;
  readonly setDraft: (change: (draft: RestoreDraft) => RestoreDraft) => void;
}

/** Each item of the backup under its heading, beside this Mac's, with what the restore does with it. */
export function RestoreTable({ preview, draft, setDraft }: TableProps): ReactElement {
  const choose: Choose = (key, change) => {
    setDraft((d) => ({ ...d, [key]: { take: false, folder: '', ...d[key], ...change } }));
  };
  return (
    <table className="backup-table">
      <thead>
        <tr>
          <th>What</th>
          <th>In the backup</th>
          <th>On this Mac</th>
          <th>Restore</th>
        </tr>
      </thead>
      {restoreGroups(preview.items).map((group) => (
        <tbody key={group.heading}>
          <tr>
            <td className="backup-group" colSpan={4}>
              {group.heading}
            </td>
          </tr>
          {group.items.map((item) => (
            <tr key={item.key}>
              <td data-label="What">
                <b>{item.name}</b>
              </td>
              <td data-label="In the backup">{item.backup}</td>
              <td data-label="On this Mac">{item.here ?? <span className="dim">—</span>}</td>
              <td data-label="Restore">
                <ItemChoice item={item} take={draft[item.key]?.take === true} choose={choose} />
                {item.folder && draft[item.key]?.take === true && (
                  <FolderBox item={item} folder={draft[item.key]?.folder ?? ''} choose={choose} />
                )}
              </td>
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  );
}

interface ChoiceProps {
  readonly item: RestoreItemView;
  readonly take: boolean;
  readonly choose: Choose;
}

/** Same, Add, or Keep this Mac's against Take the backup's. */
function ItemChoice({ item, take, choose }: ChoiceProps): ReactElement {
  const how = restoreChoice(item);
  if (how === 'same') return <span className="chip">Same</span>;
  if (how === 'add') {
    return (
      <label>
        <input
          type="checkbox"
          checked={take}
          onChange={(e) => {
            choose(item.key, { take: e.target.checked });
          }}
        />{' '}
        Add
      </label>
    );
  }
  const side = (taking: boolean, label: string) => (
    <button
      type="button"
      className={take === taking ? 'on' : ''}
      onClick={() => {
        choose(item.key, { take: taking });
      }}
    >
      {label}
    </button>
  );
  return (
    <span className="backup-seg">
      {side(false, 'Keep this Mac’s')}
      {side(true, 'Take the backup’s')}
    </span>
  );
}

interface FolderProps {
  readonly item: RestoreItemView;
  readonly folder: string;
  readonly choose: Choose;
}

/** Where a new project's folder is on this Mac, as found or as the user types it. */
function FolderBox({ item, folder, choose }: FolderProps): ReactElement | null {
  if (!item.folder) return null;
  const chip = folderChip(item.folder.status);
  return (
    <div className="backup-folder">
      <span className={`chip ${chip.tone}`}>{chip.text}</span>
      <input
        type="text"
        placeholder={`Folder on this Mac, such as ~/code/${item.name}`}
        value={folder}
        onChange={(e) => {
          choose(item.key, { folder: e.target.value });
        }}
      />
      <small className="dim">was {item.folder.was}</small>
    </div>
  );
}
