'use client';

import { useState, type ReactElement } from 'react';
import type { Source } from '../../lib/schedules';
import type { TriggerForm } from '../../lib/trigger-form';
import { serverApi } from '../server-api';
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
        <Confirm
          label="New secret"
          ask="The old secret stops working at once. Make a new one?"
          busy={busy}
          onYes={() => {
            run(() => serverApi.renewWebhookSecret(form.name), onChanged);
          }}
        />
      )}
      <Confirm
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

/** A button that asks once more, on the page, before it acts. */
function Confirm(props: {
  readonly label: string;
  readonly ask: string;
  readonly busy: boolean;
  readonly onYes: () => void;
}): ReactElement {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button
        type="button"
        disabled={props.busy}
        onClick={() => {
          setAsking(true);
        }}
      >
        {props.label}
      </button>
    );
  }
  return (
    <span className="trigger-confirm">
      {props.ask}
      <button
        type="button"
        className="danger"
        disabled={props.busy}
        onClick={() => {
          setAsking(false);
          props.onYes();
        }}
      >
        Yes, {props.label.toLowerCase()}
      </button>
      <button
        type="button"
        onClick={() => {
          setAsking(false);
        }}
      >
        No
      </button>
    </span>
  );
}

function CopyButton({ text }: { readonly text: string }): ReactElement {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
        });
      }}
    >
      {copied ? 'Copied' : 'Copy call'}
    </button>
  );
}

/** Whether the sync reads this project's issues, and the chain their cards take unless a label picks another. */
function IssueSettings(props: { readonly sync: NonNullable<Source['sync']>; readonly onChanged: () => void }) {
  const { sync, onChanged } = props;
  const [on, setOn] = useState(sync.on);
  const [chain, setChain] = useState(sync.chain);
  const chains = useChains();
  const { error, busy, run } = useRun();
  const changed = on !== sync.on || chain !== sync.chain;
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
      <button
        type="button"
        className="primary"
        disabled={busy || !changed}
        onClick={() => {
          run(() => serverApi.setProjectIssues(sync.projectId, { on, chain }), onChanged);
        }}
      >
        Save
      </button>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
