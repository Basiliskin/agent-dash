'use client';

import { useState, type ReactElement } from 'react';
import type { ProjectView } from '@agent-board/events';
import { checkToSave } from '../../lib/projects';
import { serverApi } from '../server-api';
import { useSave } from './project-pane';

interface Props {
  readonly project: ProjectView;
  readonly onSaved: (project: ProjectView) => void;
}

/**
 * The project's check: a command the server runs in the task's worktree, outside the sandbox, after each task that
 * commits. A failure stops the card in Needs review as a blocking finding. Empty for no check.
 */
export function ProjectCheck({ project, onSaved }: Props): ReactElement {
  const [command, setCommand] = useState(project.check?.command ?? '');
  const [minutes, setMinutes] = useState(project.check ? String(project.check.timeoutMinutes) : '');
  const { error, busy, run } = useSave(onSaved);
  const save = (check: ReturnType<typeof checkToSave>): void => {
    run(() => serverApi.setProjectCheck(project.id, check));
  };
  return (
    <section className="project-check">
      <h2>Check</h2>
      <p className="hint">
        A command the board runs outside the sandbox, in the task’s worktree, after each task that commits: for checks
        the sandbox stops, such as browser tests. If it fails, the card stops in Needs review with its output as a
        blocking finding. One check runs at a time across the board.
      </p>
      <CheckFields command={command} minutes={minutes} onCommand={setCommand} onMinutes={setMinutes} />
      {error && <p className="error">{error}</p>}
      <div className="buttons">
        <button
          type="button"
          disabled={busy || command.trim() === ''}
          onClick={() => {
            save(checkToSave(command, minutes));
          }}
        >
          Save check
        </button>
        {project.check && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setCommand('');
              setMinutes('');
              save(undefined);
            }}
          >
            Remove check
          </button>
        )}
      </div>
    </section>
  );
}

interface FieldsProps {
  readonly command: string;
  readonly minutes: string;
  readonly onCommand: (command: string) => void;
  readonly onMinutes: (minutes: string) => void;
}

/** The check's command, one line, and its time limit, empty for the server's 15 minutes. */
function CheckFields({ command, minutes, onCommand, onMinutes }: FieldsProps): ReactElement {
  return (
    <>
      <label>
        Command
        <input
          type="text"
          placeholder="npm run test:e2e"
          value={command}
          onChange={(e) => {
            onCommand(e.target.value);
          }}
        />
      </label>
      <label>
        Time limit, minutes
        <input
          type="number"
          min={1}
          max={120}
          step={1}
          inputMode="numeric"
          placeholder="15"
          value={minutes}
          onChange={(e) => {
            onMinutes(e.target.value);
          }}
        />
      </label>
    </>
  );
}
