/**
 * Where the task's app runs, the only place its browser may open, and how to start it: as the project's toolchains
 * say, `{{port}}` in each hint being the task's port, or by an npm example when none of them says.
 */
export function appLines(port: number, hints: readonly string[] = []): string[] {
  const at = `http://localhost:${String(port)}`;
  return [
    `Your port is ${String(port)}. Your browser tools can open only ${at} and http://127.0.0.1:${String(port)}.`,
    ...(hints.length === 0 ? exampleLines(port) : hintLines(port, hints)),
    'Use a plain `&`, not `nohup`: the sandbox refuses it with "can\'t detach from console".',
    'Leave it running: whenever your session ends, a question included, the board stops all you started, so the port',
    'is free when the answers bring you back. Never ask the user to stop a process or free a port; to restart the app',
    'another way when you cannot stop it, ask a question recommending "Go on", and start it anew when you resume.',
  ];
}

function exampleLines(port: number): string[] {
  return [
    `To look at the app, start it from your working folder on port ${String(port)}, in the background with its output`,
    `sent to a file outside that folder (for example \`PORT=${String(port)} npm run dev > "$TMPDIR/app.log" 2>&1 &\`),`,
    'then wait until it answers.',
  ];
}

function hintLines(port: number, hints: readonly string[]): string[] {
  return [
    `To look at the app, start it from your working folder on port ${String(port)}, in the background with its output`,
    'sent to a file outside that folder (end the command with `> "$TMPDIR/app.log" 2>&1 &`, with another file for each',
    "further command), then wait until it answers. How to start it, from the project's toolchains:",
    '',
    ...hints.map((hint) => `- ${hint.replaceAll('{{port}}', String(port))}`),
    '',
    'If none of these fits this app, start it the way its own files say, on the same port.',
  ];
}
