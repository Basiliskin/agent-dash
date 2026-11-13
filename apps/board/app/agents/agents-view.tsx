'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactElement } from 'react';
import type { AgentView } from '@agent-board/events';
import { agentLimits } from '../../lib/capacity';
import { serverApi } from '../server-api';

/** Every agent in the agents folder, read only: agents are changed by editing their files. */
export function AgentsView(): ReactElement {
  const [agents, setAgents] = useState<AgentView[]>([]);
  const [error, setError] = useState<string>();

  useEffect(() => {
    serverApi.agents().then(setAgents, (e: unknown) => {
      setError(String(e));
    });
  }, []);

  return (
    <main className="agents">
      <nav className="top-nav">
        <Link href="/">← Board</Link>
      </nav>
      <h1>Agents</h1>
      <p className="hint">Each agent is a folder under agents/. Edit its role.md and agent.json to change it.</p>
      {error && <p className="error">{error}</p>}
      {agents.map((agent) => (
        <section key={agent.name} className="agent">
          <h2>{agent.name}</h2>
          <p>{agent.summary}</p>
          <p className="agent-limits">{agentLimits(agent)}</p>
          <p className="agent-tools">{agent.tools.join(', ')}</p>
        </section>
      ))}
    </main>
  );
}
