'use client';

import Link from 'next/link';
import { useState, type ReactElement } from 'react';
import type { AgentView, LessonView } from '@agent-board/events';
import {
  AGENT_TABS,
  LESSON_STATE,
  agentLessons,
  initialTab,
  recordLine,
  runStatus,
  type AgentTab,
} from '../../lib/agents-page';
import { ago, money } from '../../lib/board';
import { agentLimits } from '../../lib/capacity';
import { isOpen } from '../../lib/lessons';
import { LessonCard } from './lesson-card';

interface PaneProps {
  readonly agent: AgentView;
  readonly lessons: readonly LessonView[];
  readonly onChange: () => void;
}

/** One agent: what it does and how its tasks went, with tabs for its lessons, role, runs and settings. */
export function AgentPane({ agent, lessons, onChange }: PaneProps): ReactElement {
  const [tab, setTab] = useState<AgentTab>(() => initialTab(lessons, agent.name));
  const own = agentLessons(lessons, agent.name);
  return (
    <>
      <h2 className="agent-title">{agent.name}</h2>
      <p>{agent.summary}</p>
      <p className="dim">{recordLine(agent.record)}</p>
      <div className="tabs" role="tablist">
        {AGENT_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={t.key === tab}
            onClick={() => {
              setTab(t.key);
            }}
          >
            {t.label}
            {t.key === 'lessons' && own.length > 0 && ` ${String(own.length)}`}
          </button>
        ))}
      </div>
      {tab === 'lessons' && <AgentLessons lessons={own} onChange={onChange} />}
      {tab === 'role' && <pre className="agent-role">{agent.role}</pre>}
      {tab === 'runs' && <Runs agent={agent} />}
      {tab === 'settings' && <Settings agent={agent} />}
    </>
  );
}

function AgentLessons({
  lessons,
  onChange,
}: {
  readonly lessons: readonly LessonView[];
  readonly onChange: () => void;
}): ReactElement {
  if (lessons.length === 0) return <p className="dim">No lessons yet.</p>;
  return (
    <>
      {lessons.map((lesson) =>
        isOpen(lesson) ? (
          <LessonCard key={lesson.id} lesson={lesson} onChange={onChange} />
        ) : (
          <p key={lesson.id} className="lesson-past">
            <span className={`chip tone-${LESSON_STATE[lesson.status].tone}`}>{LESSON_STATE[lesson.status].label}</span>{' '}
            “{lesson.comment}” <span className="dim">· {lesson.cardTitle}</span>
          </p>
        ),
      )}
    </>
  );
}

function Runs({ agent }: { readonly agent: AgentView }): ReactElement {
  if (agent.runs.length === 0) return <p className="dim">This agent has not run a task yet.</p>;
  const now = new Date();
  return (
    <table className="agent-runs">
      <tbody>
        {agent.runs.map((run) => (
          <tr key={run.taskId}>
            <td>
              <Link href={`/cards/${run.cardId}`}>{run.cardTitle}</Link>
              <small className="dim"> · {run.title}</small>
            </td>
            <td>
              <span className={`run-status ${run.status}`}>{runStatus(run.status)}</span>
              {run.sentBack > 0 && <span className="run-status sent-back"> · sent back {run.sentBack}×</span>}
            </td>
            <td className="dim">{run.turns} turns</td>
            <td className="dim">{money(run.costUsd)}</td>
            <td className="dim">{ago(run.at, now)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Settings({ agent }: { readonly agent: AgentView }): ReactElement {
  return (
    <dl className="agent-settings">
      <dt>Limits</dt>
      <dd>
        {agentLimits(agent)} · <Link href="/settings">change on the Settings page</Link>
      </dd>
      <dt>Tools</dt>
      <dd>{agent.tools.join(', ') || '—'}</dd>
      {agent.servers.length > 0 && (
        <>
          <dt>Tool servers</dt>
          <dd>
            {agent.servers.map((server) => (
              <div key={server.name} className={server.problem === undefined ? undefined : 'error'}>
                <code>tools/{server.name}.json</code>
                {server.problem !== undefined && <> cannot be used: {server.problem}. Its tasks fail to start.</>}
              </div>
            ))}
          </dd>
        </>
      )}
      {agent.skills && (
        <>
          <dt>Skills</dt>
          <dd>
            {agent.skills.map((skill) => (
              <div key={skill}>
                <code>
                  agents/{agent.name}/skills/{skill}/
                </code>
              </div>
            ))}
          </dd>
        </>
      )}
      <dt>Files</dt>
      <dd>
        <code>agents/{agent.name}/role.md</code> and <code>agents/{agent.name}/agent.json</code>. Edit them to change
        the agent; accepting a lesson writes role.md for you to commit. Limits set on the Settings page win over
        agent.json.
      </dd>
    </dl>
  );
}
