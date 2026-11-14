'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import type { AgentView, LessonView } from '@agent-board/events';
import { agentLimits } from '../../lib/capacity';
import { openLessonsOf } from '../../lib/lessons';
import { serverApi } from '../server-api';
import { usePolling, useServerError } from '../use-polling';
import { LessonCard } from './lesson-card';

/**
 * Every agent in the agents folder, with the lessons waiting under it. Agents are changed by editing their files,
 * or by accepting a lesson, which has the server rewrite the agent's role.md.
 */
export function AgentsView(): ReactElement {
  const [agents, setAgents] = useState<AgentView[]>([]);
  const [lessons, setLessons] = useState<LessonView[]>([]);
  const { error, fail } = useServerError();

  const refresh = useCallback(() => {
    serverApi.lessons().then(setLessons, fail);
  }, [fail]);
  // Accepting a lesson rewrites an agent's role.md, so agents are read again after each decision.
  const loadAgents = useCallback(() => {
    serverApi.agents().then(setAgents, fail);
  }, [fail]);
  const decided = () => {
    refresh();
    loadAgents();
  };

  useEffect(loadAgents, [loadAgents]);
  usePolling(refresh);

  return (
    <main className="agents">
      <nav className="top-nav">
        <Link href="/">← Board</Link>
      </nav>
      <h1>Agents</h1>
      <p className="hint">
        Each agent is a folder under agents/. Edit its role.md and agent.json to change it, or accept a lesson below.
        Accepted changes are written to role.md for you to commit.
      </p>
      {error && <p className="error">{error}</p>}
      {agents.map((agent) => (
        <section key={agent.name} className="agent">
          <h2>{agent.name}</h2>
          <p>{agent.summary}</p>
          <p className="agent-limits">{agentLimits(agent)}</p>
          <p className="agent-tools">{agent.tools.join(', ')}</p>
          {openLessonsOf(lessons, agent.name).map((lesson) => (
            <LessonCard key={lesson.id} lesson={lesson} onChange={decided} />
          ))}
        </section>
      ))}
    </main>
  );
}
