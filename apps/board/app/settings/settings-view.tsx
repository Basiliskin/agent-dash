'use client';

import { useCallback, useEffect, useState, type ReactElement } from 'react';
import type { DefaultLimitValues, LimitsView, LimitValueView } from '@agent-board/events';
import {
  AGENT_LIMIT_FIELDS,
  DEFAULT_LIMIT_FIELDS,
  draftChanged,
  limitBody,
  limitDraft,
  limitText,
  sourceWord,
  type LimitDraft,
  type LimitField,
  type LimitKey,
} from '../../lib/settings';
import { ActButton } from '../act-button';
import { serverApi } from '../server-api';
import { useServerError } from '../use-polling';
import { useServerAction } from '../use-server-action';
import { BackupSection } from './backup-section';
import './settings.css';

/**
 * The limits tasks run with: the defaults, then each agent's own. An empty box follows the next scope, and each box
 * says what is in force and where it comes from.
 */
export function SettingsView(): ReactElement {
  const [view, setView] = useState<LimitsView>();
  const { error, fail } = useServerError();
  const load = useCallback(() => {
    serverApi.limits().then(setView, fail);
  }, [fail]);
  useEffect(load, [load]);
  return (
    <main className="ui settings-page">
      <header className="settings-head">
        <h1>Settings</h1>
        <span className="dim">Auto, the turns, time and cost tasks may use, and backups</span>
      </header>
      {error && <p className="error">{error}</p>}
      <AutoSetting />
      <section className="settings-body">
        {view && <LimitsSection view={view} setView={setView} />}
        <BackupSection />
      </section>
    </main>
  );
}

/** The default limits, then each agent's. */
function LimitsSection({
  view,
  setView,
}: {
  readonly view: LimitsView;
  readonly setView: (view: LimitsView) => void;
}): ReactElement {
  return (
    <>
      <h2>Default limits</h2>
      <p className="hint">
        For every agent that sets nothing of its own, and the budget of every card whose limit you have not raised. An
        empty box follows the server.
      </p>
      <LimitsRow
        key={JSON.stringify(view.defaults.set)}
        fields={DEFAULT_LIMIT_FIELDS}
        set={view.defaults.set}
        inForce={view.defaults.inForce}
        onSaved={setView}
      />
      <h2>Agents</h2>
      <p className="hint">An empty box follows the agent’s agent.json, then the defaults.</p>
      {view.agents.map((agent) => (
        <LimitsRow
          key={`${agent.name}:${JSON.stringify(agent.set)}`}
          agent={agent.name}
          fields={AGENT_LIMIT_FIELDS}
          set={agent.set}
          inForce={agent.inForce}
          onSaved={setView}
        />
      ))}
      <p className="hint">
        Time and cost limits apply to running tasks at once. A new turn limit applies from a task’s next start or
        resume. Task cost counts one run of a task: from its start or a send-back, fixes and answers included.
      </p>
    </>
  );
}

/**
 * The Auto switch for every card that follows Settings. With it on, the server sends the reply a person would at each
 * stop that has one, after five seconds with Undo.
 */
function AutoSetting(): ReactElement {
  const [on, setOn] = useState<boolean>();
  const { fail } = useServerError();
  const server = useServerAction();
  useEffect(() => {
    serverApi.auto().then((view) => {
      setOn(view.on);
    }, fail);
  }, [fail]);
  return (
    <section className="settings-auto">
      <h2>Auto</h2>
      <p className="hint">
        With Auto on, a card that stops goes on by itself after five seconds, unless you press Undo: answers take the
        recommended answers, plan edits are applied, a failed task is sent back with its suggested comment (twice at
        most), finished work is approved and its draft pull request opened, and a pull request that conflicts with main
        is updated from main. Checkpoints, merging a pull request, a card over its cost limit and a task that looks
        stuck still wait for you. Each card can turn it off for itself.
      </p>
      {on !== undefined && (
        <ActButton
          server={server}
          id="auto"
          label={on ? 'Auto is on: turn off' : 'Auto is off: turn on'}
          busyLabel="Saving…"
          className={on ? 'primary' : ''}
          toast={on ? 'Auto off for cards that follow Settings' : 'Auto on for cards that follow Settings'}
          call={async () => {
            setOn((await serverApi.saveAuto(!on)).on);
          }}
        />
      )}
      {server.error && <p className="error">{server.error}</p>}
    </section>
  );
}

interface RowProps {
  /** The agent whose limits these are; the defaults when absent. */
  readonly agent?: string;
  readonly fields: readonly LimitField[];
  readonly set: DefaultLimitValues;
  readonly inForce: Partial<Record<LimitKey, LimitValueView>>;
  readonly onSaved: (view: LimitsView) => void;
}

/** One scope's limits: a box for each, what is in force under it, and Save. */
function LimitsRow({ agent, fields, set, inForce, onSaved }: RowProps): ReactElement {
  const [draft, setDraft] = useState<LimitDraft>(() => limitDraft(set, fields));
  const server = useServerAction();
  const save = async () => {
    const parsed = limitBody(draft, fields);
    if ('error' in parsed) throw new Error(parsed.error);
    onSaved(await serverApi.saveLimits(agent, parsed.body));
  };
  return (
    <div className="limits-row">
      <b className="limits-scope">{agent ?? 'Defaults'}</b>
      {fields.map((field) => {
        const limit = inForce[field.key];
        return (
          <label key={field.key} className="limits-field">
            <span>
              {field.label} <small className="dim">({field.unit})</small>
            </span>
            <input
              type="number"
              min={0}
              step={field.step}
              value={draft[field.key] ?? ''}
              placeholder={limit ? limitText(limit, field) : ''}
              onChange={(e) => {
                setDraft((d) => ({ ...d, [field.key]: e.target.value }));
              }}
            />
            {limit && (
              <small className={`limits-source ${limit.source}`}>
                {limitText(limit, field)} · {sourceWord(limit.source)}
              </small>
            )}
          </label>
        );
      })}
      <ActButton
        server={server}
        id="save"
        label="Save"
        busyLabel="Saving…"
        className="primary"
        disabled={!draftChanged(draft, set, fields)}
        call={save}
        toast={agent === undefined ? 'Default limits saved' : `${agent}’s limits saved`}
      />
      {server.error && <p className="error">{server.error}</p>}
    </div>
  );
}
