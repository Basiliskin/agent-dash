// A task's own databases on the services its project ticked: their name, their filled templates, and why they failed.

/** How many lines of a failed command's output the failure shows. */
const OUTPUT_LINES = 3;

/** What `{{task}}`, `{{password}}`, `{{host}}` and `{{port}}` stand for in a service's templates. */
export interface ServiceValues {
  readonly task: string;
  readonly password: string;
  readonly host: string;
  readonly port: number;
}

/**
 * The name of the task's own database, user and key prefix: `task_` and the first 16 hex digits of its id, as MySQL
 * user names stop at 32 characters (ADR 0007).
 */
export function taskDatabaseName(taskId: string): string {
  return `task_${taskId
    .toLowerCase()
    .replace(/[^0-9a-f]/g, '')
    .slice(0, 16)}`;
}

/** The template with its four placeholders filled in. */
export function fillServiceTemplate(text: string, values: ServiceValues): string {
  return text
    .replaceAll('{{task}}', values.task)
    .replaceAll('{{password}}', values.password)
    .replaceAll('{{host}}', values.host)
    .replaceAll('{{port}}', String(values.port));
}

/** The text with every copy of the secret shown as `***`. */
export function maskSecret(text: string, secret: string): string {
  return secret === '' ? text : text.split(secret).join('***');
}

/** The service a failure is about, and where it should have answered. */
interface FailedService {
  readonly service: string;
  readonly host: string;
  readonly port: number;
}

/** Why a task's service could not be set up. */
export type ServiceFailure =
  | ({ kind: 'no-answer' } & FailedService)
  | ({ kind: 'missing-client'; program: string } & FailedService)
  | ({ kind: 'command-failed'; step: 'drop' | 'create'; name: string; output: string } & FailedService);

/** What a failed service tells the user: which service, its file, its host and port, and what to try. */
export function serviceFailure(failure: ServiceFailure): string {
  const { service, host, port } = failure;
  const which = `The service ${service} (services/${service}.json)`;
  const where = `${host}:${String(port)}`;
  if (failure.kind === 'no-answer') {
    return `${which} does not answer on ${where}. Start it with docker compose --env-file ~/.config/agent-board/env -f services/compose.yml up -d, or fix host and port in the file.`;
  }
  if (failure.kind === 'missing-client') {
    return `${which} needs ${failure.program}, which is not installed. ${installHint(failure.program)}, or fix the program in the file.`;
  }
  const lines = failure.output
    .trim()
    .split('\n')
    .filter((l) => l.trim() !== '')
    .slice(-OUTPUT_LINES);
  const said = lines.length === 0 ? 'it printed nothing' : `it said: ${lines.join(' / ')}`;
  const did = failure.step === 'drop' ? 'drop the old' : 'make the';
  return `${which} on ${where} could not ${did} database ${failure.name}: ${said}. Check the admin login in the board's env file, and that the server on ${where} is the one the file means.`;
}

/** How to install a missing program: Homebrew's formula when the path names one. */
function installHint(program: string): string {
  const formula = /^\/opt\/homebrew\/opt\/([^/]+)\//.exec(program)?.[1];
  return formula === undefined ? 'Install it' : `Install it with brew install ${formula}`;
}
