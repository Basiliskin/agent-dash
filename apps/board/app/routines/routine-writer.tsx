'use client';

import { useState, type ReactElement } from 'react';
import type { Briefing, RoutineWriterMessage } from '@agent-board/events';
import { changedSinceTrial, draftForm, routineBody, type RoutineBody, type RoutineForm } from '../../lib/routine-form';
import { nameProblem } from '../../lib/trigger-form';
import { serverApi } from '../server-api';
import { useServerAction, type ServerAction } from '../use-server-action';
import { BriefingPane } from './briefing-pane';
import { RoutineFields } from './routine-form';

/** The routine writer's first message. The page says it itself, so opening New routine costs nothing. */
const HELLO: RoutineWriterMessage = {
  from: 'writer',
  text: 'What should I watch for you, how often, and what counts as needing you? For example: "Every weekday at 9, pull requests in acme/shop waiting on my review. One older than two days needs me."',
};

interface WriterProps {
  readonly onSaved: () => void;
  readonly onClose: () => void;
}

/**
 * New routine: the talk with the routine writer, then its draft, which the user can change by hand or by asking, a
 * trial briefing made from it, and Save. All of it lives on this page until it is saved.
 */
export function RoutineWriter({ onSaved, onClose }: WriterProps): ReactElement {
  const [messages, setMessages] = useState<readonly RoutineWriterMessage[]>([HELLO]);
  const [form, setForm] = useState<RoutineForm>();
  const action = useServerAction();
  const send = (text: string, sent: () => void) => {
    const talk: RoutineWriterMessage[] = [...messages, { from: 'user', text }];
    const ask = async () => {
      const reply = await serverApi.askRoutineWriter(talk, form && routineBody(form, true));
      setMessages([...talk, { from: 'writer', text: reply.text }]);
      if (reply.draft) setForm(draftForm(reply.draft));
      sent();
    };
    action.act(ask, { key: 'ask' });
  };
  return (
    <div className="routine-writer">
      <h2>New routine</h2>
      <ol className="routine-talk" aria-label="Talk with the routine writer" aria-live="polite">
        {messages.map(({ from, text }, i) => (
          <li key={i} className={from}>
            <small className="dim">{from === 'user' ? 'You' : 'Routine writer'}</small>
            {text}
          </li>
        ))}
      </ol>
      <Say action={action} onSend={send} />
      {form && <Draft form={form} onChange={setForm} action={action} onSaved={onSaved} />}
      {action.error && (
        <p className="error" role="alert">
          {action.error}
        </p>
      )}
      <button type="button" disabled={action.busy} onClick={onClose}>
        Discard
      </button>
    </div>
  );
}

interface SayProps {
  readonly action: ServerAction;
  readonly onSend: (text: string, sent: () => void) => void;
}

/** The user's next message. What they typed stays in the box until the writer answers, so a failure loses nothing. */
function Say({ action, onSend }: SayProps): ReactElement {
  const [text, setText] = useState('');
  return (
    <form
      className="routine-say"
      onSubmit={(event) => {
        event.preventDefault();
        onSend(text.trim(), () => {
          setText('');
        });
      }}
    >
      <textarea
        aria-label="Message to the routine writer"
        rows={3}
        value={text}
        disabled={action.busy}
        onChange={(e) => {
          setText(e.target.value);
        }}
      />
      <button type="submit" disabled={action.busy || text.trim() === ''}>
        {action.pending === 'ask' ? 'Waiting for the routine writer…' : 'Send'}
      </button>
    </form>
  );
}

interface DraftProps {
  readonly form: RoutineForm;
  readonly onChange: (form: RoutineForm) => void;
  readonly action: ServerAction;
  readonly onSaved: () => void;
}

/** The draft, its trial briefing, and Save, which waits for a first trial. */
function Draft({ form, onChange, action, onSaved }: DraftProps): ReactElement {
  const [trial, setTrial] = useState<{ readonly of: RoutineForm; readonly briefing: Briefing }>();
  const { act, busy, pending } = action;
  const bad = busy || nameProblem(form.name) !== undefined;
  const save = () => {
    const name = form.name.trim();
    act(() => serverApi.saveRoutine(undefined, routineBody(form, true)), { toast: `Saved ${name}`, done: onSaved });
  };
  const tryIt = async () => {
    setTrial({ of: form, briefing: await makeTrial(routineBody(form, true)) });
  };
  return (
    <form
      className="trigger-form routine-draft"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <h3>The draft</h3>
      <fieldset disabled={busy}>
        <RoutineFields form={form} created onChange={onChange} />
      </fieldset>
      <div className="trigger-actions">
        <button
          type="button"
          disabled={bad}
          onClick={() => {
            act(tryIt, { key: 'trial' });
          }}
        >
          {trial ? 'Make another trial briefing' : 'Make a trial briefing'}
        </button>
        <button type="submit" className="primary" disabled={bad || trial === undefined}>
          Save
        </button>
        <small className="hint">{draftHint(pending, trial && changedSinceTrial(form, trial.of))}</small>
      </div>
      {trial && (
        <section className="routine-trial" aria-label="Trial briefing">
          <BriefingPane briefing={trial.briefing} trial />
        </section>
      )}
    </form>
  );
}

/** Starts a trial briefing and asks for it until it is made. A dropped connection is tried again; a refusal ends it. */
async function makeTrial(body: RoutineBody): Promise<Briefing> {
  const { id } = await serverApi.startTrial(body);
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    try {
      const { briefing } = await serverApi.trial(id);
      if (briefing) return briefing;
    } catch (error) {
      // `fetch` throws a TypeError when it could not reach the board at all, as when a phone was asleep.
      if (!(error instanceof TypeError)) throw error;
    }
  }
}

/** What to know beside the draft's buttons; `changed` is whether it changed since its trial, when it had one. */
function draftHint(pending: string | undefined, changed: boolean | undefined): string {
  if (pending === 'trial') return 'Making a trial briefing. This can take a few minutes.';
  if (changed === undefined) return 'See a trial briefing first; then you can save. It costs what a real one would.';
  return changed ? 'The draft changed since this trial.' : '';
}
