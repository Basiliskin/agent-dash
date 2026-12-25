// A `.env` file's text, with some of its keys set.

/** A line that sets a key, `export` before it or not. */
const ACTIVE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.]*)\s*=/;
/** A line that would set a key but is commented out, as Laravel's `.env.example` does with `# DB_HOST=`. */
const COMMENTED = /^\s*#\s*([A-Za-z_][A-Za-z0-9_.]*)\s*=/;
/** A value that needs no quotes. */
const PLAIN = /^[A-Za-z0-9_.:/@+,-]*$/;

/**
 * The text with each key set to its value: on the first line that sets it, else on the first commented-out line that
 * would, else on a new line at the end. Every other line, and the final newline, stays as it was.
 */
export function withEnvKeys(text: string, keys: Readonly<Record<string, string>>): string {
  const endsInNewline = text.endsWith('\n');
  const lines = text === '' ? [] : (endsInNewline ? text.slice(0, -1) : text).split('\n');
  const before = lines.length;
  for (const [key, value] of Object.entries(keys)) {
    const line = `${key}=${envValue(value)}`;
    const active = lines.findIndex((l) => ACTIVE.exec(l)?.[1] === key);
    const at = active >= 0 ? active : lines.findIndex((l) => COMMENTED.exec(l)?.[1] === key);
    if (at >= 0) lines[at] = line;
    else lines.push(line);
  }
  if (lines.length === 0) return '';
  return lines.join('\n') + (endsInNewline || lines.length > before ? '\n' : '');
}

/** The value as a `.env` file reads it: in double quotes, escaped, when it has anything but plain characters. */
function envValue(value: string): string {
  if (PLAIN.test(value)) return value;
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\$/g, '\\$')}"`;
}
