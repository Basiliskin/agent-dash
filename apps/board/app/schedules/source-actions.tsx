'use client';

import { useState, type ReactElement } from 'react';
import { ConfirmButton } from '../confirm-button';
import { changedIssueSettings, type Source } from '../../lib/schedules';
import type { JiraProject } from '@agent-board/events';
import type { TriggerForm } from '../../lib/trigger-form';
import { serverApi } from '../server-api';
import { useCopy } from '../toast';
import { ChainSelect, useChains, useRun } from './trigger-form';

interface ActionsProps {
  readonly source: Source;
  readonly onEdit: (form: TriggerForm) => void;
  readonly onChanged: () => void;
}

/** What the user can do with the picked source: change or delete its file, renew a webhook's secret, copy its call. */
export function SourceActions({ source, onEdit, onChanged }: ActionsProps): ReactElement | null {
  const { error, busy, run } = useRun();
  const { form } = source;
  if (source.sync) return <IssueSettings key={source.key} sync={source.sync} onChanged={onChanged} />;
  if (!form) return null;
  return (
    <div className="trigger-bar">
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          onEdit(form);
        }}
      >
        Change
      </button>
      {source.kind === 'webhook' && source.detail && <CopyButton text={source.detail} />}
      {source.ownSecret && (
        <ConfirmButton
          label="New secret"
          ask="The old secret stops working at once. Make a new one?"
          busy={busy}
          onYes={() => {
            run(() => serverApi.renewWebhookSecret(form.name), onChanged);
          }}
        />
      )}
      <ConfirmButton
        label="Delete"
        ask={`Delete ${form.kind}s/${form.name}.json? The cards it made stay.`}
        busy={busy}
        onYes={() => {
          run(() => serverApi.deleteTrigger(form.kind, form.name), onChanged);
        }}
      />
      {error && <p className="error">{error}</p>}
    </div>
  );
}

function CopyButton({ text }: { readonly text: string }): ReactElement {
  const copy = useCopy();
  return (
    <button
      type="button"
      onClick={() => {
        copy(text, 'Call');
      }}
    >
      Copy call
    </button>
  );
}

/**
 * Whether the sync reads this project's issues, the chain their cards take unless a label picks another, and whether
 * they come from the repo's GitHub Issues or a Jira project.
 */
function IssueSettings(props: { readonly sync: NonNullable<Source['sync']>; readonly onChanged: () => void }) {
  const { sync, onChanged } = props;
  const [on, setOn] = useState(sync.on);
  const [chain, setChain] = useState(sync.chain);
  const [jira, setJira] = useState(sync.jira);
  const chains = useChains();
  const { error, busy, run } = useRun();
  const next = changedIssueSettings(sync, { on, chain, ...(jira ? { jira } : {}) });
  return (
    <div className="trigger-bar">
      <label className="trigger-check">
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => {
            setOn(e.target.checked);
          }}
        />
        Read this project’s issues
      </label>
      <label className="trigger-check">
        Usual chain
        <ChainSelect value={chain} choices={chains} onChange={setChain} bare />
      </label>
      <JiraFields jira={jira} onChange={setJira} />
      <button
        type="button"
        className="primary"
        disabled={busy || next === undefined}
        onClick={() => {
          if (next) run(() => serverApi.setProjectIssues(sync.projectId, next), onChanged);
        }}
      >
        Save
      </button>
      {error && <p className="error">{error}</p>}
    </div>
  );
}

/** Where a project's issues come from: GitHub, or a Jira project's site and key. */
function JiraFields(props: { readonly jira: JiraProject | undefined; readonly onChange: (j?: JiraProject) => void }) {
  const { jira, onChange } = props;
  const text = (name: 'site' | 'key', label: string, placeholder: string) => (
    <input
      aria-label={label}
      placeholder={placeholder}
      value={jira?.[name] ?? ''}
      onChange={(e) => {
        onChange({ site: jira?.site ?? '', key: jira?.key ?? '', [name]: e.target.value });
      }}
    />
  );
  return (
    <>
      <label className="trigger-check">
        From
        <select
          value={jira ? 'jira' : 'github'}
          onChange={(e) => {
            onChange(e.target.value === 'jira' ? { site: '', key: '' } : undefined);
          }}
        >
          <option value="github">GitHub issues</option>
          <option value="jira">a Jira project</option>
        </select>
      </label>
      {jira && text('site', 'Jira site', 'acme.atlassian.net')}
      {jira && text('key', 'Jira project key', 'SHOP')}
    </>
  );
}
