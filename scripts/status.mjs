#!/usr/bin/env node
// Prints every card with its agent, column, task status and failure, then capacity, from a running server.
//
// Environment:
//   SERVER_URL  default http://localhost:3001
const server = process.env.SERVER_URL ?? 'http://localhost:3001';

const get = async (path) => {
  const response = await fetch(`${server}${path}`);
  if (!response.ok) throw new Error(`${path} answered ${String(response.status)}`);
  return response.json();
};

try {
  for (const summary of await get('/cards')) {
    const card = await get(`/cards/${summary.id}`);
    const task = card.tasks.at(-1) ?? {};
    const failure = task.failure ? JSON.stringify(task.failure) : '';
    console.log(
      [summary.id.slice(0, 8), card.agent.padEnd(12), card.column.padEnd(12), (task.status ?? '').padEnd(11)].join(' '),
      card.title,
      failure && `\n         ${failure}`,
      card.pullRequestUrl ? `\n         ${card.pullRequestUrl}` : '',
    );
  }
  const capacity = await get('/capacity');
  const usage =
    capacity.fiveHourUtilization === undefined
      ? ''
      : `, plan usage ${String(Math.round(capacity.fiveHourUtilization * 100))}%`;
  console.log(
    `\nRunning ${String(capacity.running)} of ${String(capacity.limit)}${usage}${capacity.heldForUsage ? ', new starts held' : ''}`,
  );
} catch (error) {
  console.error(`Could not reach the server at ${server}: ${String(error)}`);
  process.exitCode = 1;
}
