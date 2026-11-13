#!/usr/bin/env node
// Prints every card with its column and chain (each task's agent and status), any failure or proposal, then
// capacity, from a running server.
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
    const chain = card.tasks.map((t) => `${t.agent}:${t.status}`).join(' → ');
    const failures = card.tasks.flatMap((t) =>
      t.failure ? [`\n         ${t.agent}: ${JSON.stringify(t.failure)}`] : [],
    );
    const proposal = (card.proposal?.edits ?? []).map((e) => `\n         proposed: ${e.description} (${e.reason})`);
    console.log(
      [summary.id.slice(0, 8), card.column.padEnd(12)].join(' '),
      card.title,
      `\n         ${chain}`,
      ...failures,
      ...proposal,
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
