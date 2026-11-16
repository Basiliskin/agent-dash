'use client';

import { useCallback, useEffect, useState, type ReactElement } from 'react';
import type { AgentView, LessonView } from '@agent-board/events';
import { LESSONS, inboxLessons, initialPane, recordLine, recordShares, waitingCount } from '../../lib/agents-page';
import { waitsForUser } from '../../lib/lessons';
import { useHashPick } from '../use-hash-pick';
import { serverApi } from '../server-api';
import { usePolling, useServerError } from '../use-polling';
import { AgentPane } from './agent-pane';
import { LessonCard } from './lesson-card';
import { NewAgentDialog } from './new-agent-dialog';
import './agents.css';

/**
 * Every agent in the agents folder: a rail with the lessons that wait for you and each agent with its record, and the
 * picked one beside it. Agents change by editing their files, or by accepting a lesson, which rewrites role.md; a new
 * one can be made from a skill folder.
 */
export function AgentsView(): ReactElement {
  const { agents, lessons, error, decided } = useAgents();
  const [picked, setPicked] = useState<string>();
  useHashPick(setPicked);
  const known = picked === LESSONS || agents.some((a) => a.name === picked);
  const pane = picked !== undefined && known ? picked : initialPane(agents, lessons);
  const agent = agents.find((a) => a.name === pane);
  const waiting = lessons.filter(waitsForUser).length;
  return (
    <main className="ui agents-page">
      <header className="agents-head">
        <h1>Agents</h1>
        <span className="dim">
          {agents.length} agents · {waiting === 0 ? 'nothing waits for you' : `${String(waiting)} waiting for you`}
        </span>
        <NewAgentButton
          taken={agents.map((a) => a.name)}
          onCreated={(name) => {
            decided();
            setPicked(name);
          }}
        />
      </header>
      {error && <p className="error">{error}</p>}
      <div className="agents-split">
        <AgentsRail agents={agents} lessons={lessons} pane={pane} onPane={setPicked} />
        <section className="agents-pane">
          {agent ? (
            <AgentPane key={agent.name} agent={agent} lessons={lessons} onChange={decided} />
          ) : (
            <Inbox lessons={lessons} onChange={decided} />
          )}
        </section>
      </div>
    </main>
  );
}

/** "+ Agent from skill", and the dialog it opens. */
function NewAgentButton(props: {
  readonly taken: readonly string[];
  readonly onCreated: (name: string) => void;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const close = () => {
    setOpen(false);
  };
  return (
    <>
      <button
        type="button"
        className="new-agent-button"
        onClick={() => {
          setOpen(true);
        }}
      >
        + Agent from skill
      </button>
      {open && (
        <NewAgentDialog
          taken={props.taken}
          onClose={close}
          onCreated={(name) => {
            close();
            props.onCreated(name);
          }}
        />
      )}
    </>
  );
}

/** The agents and lessons, with lessons polled and agents read again after each decision, since accepting rewrites role.md. */
function useAgents(): { agents: AgentView[]; lessons: LessonView[]; error?: string; decided: () => void } {
  const [agents, setAgents] = useState<AgentView[]>([]);
  const [lessons, setLessons] = useState<LessonView[]>([]);
  const { error, fail } = useServerError();
  const loadLessons = useCallback(() => {
    serverApi.lessons().then(setLessons, fail);
  }, [fail]);
  const loadAgents = useCallback(() => {
    serverApi.agents().then(setAgents, fail);
  }, [fail]);
  useEffect(loadAgents, [loadAgents]);
  usePolling(loadLessons);
  const decided = () => {
    loadLessons();
    loadAgents();
  };
  return { agents, lessons, ...(error ? { error } : {}), decided };
}

interface RailProps {
  readonly agents: readonly AgentView[];
  readonly lessons: readonly LessonView[];
  readonly pane: string;
  readonly onPane: (pane: string) => void;
}

function AgentsRail({ agents, lessons, pane, onPane }: RailProps): ReactElement {
  const waiting = lessons.filter(waitsForUser).length;
  return (
    <nav className="agents-rail">
      <button
        type="button"
        className={pane === LESSONS ? 'on' : ''}
        onClick={() => {
          onPane(LESSONS);
        }}
      >
        <b>Lessons {waiting > 0 && <span className="chip tone-plan">{waiting}</span>}</b>
        <small>waiting for you</small>
      </button>
      {agents.map((agent) => {
        const count = waitingCount(lessons, agent.name);
        return (
          <button
            key={agent.name}
            type="button"
            className={pane === agent.name ? 'on' : ''}
            onClick={() => {
              onPane(agent.name);
            }}
          >
            <b>
              {agent.name} {count > 0 && <span className="chip tone-plan">{count}</span>}
            </b>
            <RecordBar agent={agent} />
            <small>{recordLine(agent.record)}</small>
          </button>
        );
      })}
    </nav>
  );
}

/** The agent's tasks as one bar: done, failed, and still open. */
function RecordBar({ agent }: { readonly agent: AgentView }): ReactElement {
  const shares = recordShares(agent.record);
  return (
    <span className="record-bar" title={recordLine(agent.record)}>
      <span className="ok" style={{ width: `${String(shares.done)}%` }} />
      <span className="bad" style={{ width: `${String(shares.failed)}%` }} />
      <span className="info" style={{ width: `${String(shares.open)}%` }} />
    </span>
  );
}

function Inbox({
  lessons,
  onChange,
}: {
  readonly lessons: readonly LessonView[];
  readonly onChange: () => void;
}): ReactElement {
  const inbox = inboxLessons(lessons);
  if (inbox.length === 0) {
    return (
      <p className="dim">
        Nothing waits for you. A lesson appears here when you send a card back and ask for a change to the agent.
      </p>
    );
  }
  return (
    <>
      {inbox.map((lesson) => (
        <LessonCard key={lesson.id} lesson={lesson} showAgent onChange={onChange} />
      ))}
    </>
  );
}
