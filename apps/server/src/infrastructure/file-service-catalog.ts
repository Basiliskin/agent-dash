import { isIP } from 'node:net';
import { ServiceCatalog, type Service, type ServiceFile } from '../application/service-ports.js';
import { PASSWORD_HASH_VARIABLE } from '../domain/remote-access.js';
import { asFields, descriptionOf, envTexts, isTextList, readJsonFiles, VARIABLE } from './json-files.js';

const HOST_NAME = /^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)*$/;
const PLACEHOLDER = /\{\{[^{}]*\}\}/g;
const KNOWN = ['{{task}}', '{{password}}', '{{host}}', '{{port}}'];

/**
 * Reads services from `services/<name>.json`. Never writes them. A file holds a `description`; the `host` and `port`
 * the server answers on; `admin`, `{ "variable", "as" }`, the board's variable holding the admin login and the one the
 * commands get it in; `create`, `drop` and `list`, each a program and its arguments, run with no shell; and in `env`
 * the `.env` keys it sets. `create`, `drop` and `env` may hold `{{task}}`, `{{host}}` and `{{port}}`, and all but `drop`
 * `{{password}}`; `list`, which prints the name of every task's database, only `{{host}}` and `{{port}}`. A file that cannot be read, or whose admin variable is not set, is listed with the reason. The server itself is
 * never called.
 */
export class FileServiceCatalog extends ServiceCatalog {
  constructor(
    private readonly servicesDir: string,
    /** The board's variables, its env file's included. */
    private readonly env: Readonly<Record<string, string | undefined>>,
  ) {
    super();
  }

  list(): Promise<ServiceFile[]> {
    return readJsonFiles(this.servicesDir, (name, fields) => ({ service: this.service(name, fields) }));
  }

  private service(name: string, fields: Record<string, unknown>): Service {
    const { create, list, admin } = fields;
    return {
      name,
      ...descriptionOf(fields),
      host: hostOf(fields['host']),
      port: portOf(fields['port']),
      ...(create === undefined ? {} : { create: commandOf('create', create) }),
      drop: dropOf(fields['drop']),
      ...(list === undefined ? {} : { list: listOf(list) }),
      env: envOf(fields['env']),
      ...(admin === undefined ? {} : { admin: this.admin(admin) }),
    };
  }

  /** The admin login, read from the variable the file names. A problem names the variable, never its value. */
  private admin(value: unknown): NonNullable<Service['admin']> {
    const { variable, as } = asFields(value, 'admin');
    if (!isVariable(variable) || !isVariable(as)) {
      throw new Error('"admin" needs "variable" (holding the admin login) and "as" (what the commands read it from)');
    }
    // The commands of a service file would get the board's password hash: no file may name it.
    if (variable === PASSWORD_HASH_VARIABLE) throw new Error("its admin login cannot be the board's password hash");
    const login = this.env[variable];
    if (login === undefined || login === '') {
      throw new Error(`its admin login needs ${variable} set in the server's environment`);
    }
    return { as, value: login };
  }
}

function isVariable(value: unknown): value is string {
  return typeof value === 'string' && VARIABLE.test(value);
}

function hostOf(value: unknown): string {
  if (typeof value !== 'string' || (isIP(value) === 0 && !HOST_NAME.test(value))) {
    throw new Error('it needs "host": a host name or IP address, such as "127.0.0.1"');
  }
  return value;
}

function portOf(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 65535) {
    throw new Error('it needs "port": a whole number from 1 to 65535');
  }
  return value;
}

function programOf(field: string, value: unknown): string[] {
  if (!isTextList(value) || value.length === 0 || value[0] === '') {
    throw new Error(`"${field}" must be a list of text: the program and its arguments`);
  }
  return value;
}

/** A program and its arguments, which must name the task: without `{{task}}` it would touch every task's data. */
function commandOf(field: string, given: unknown): string[] {
  const value = programOf(field, given);
  if (!value.some((text) => text.includes('{{task}}'))) throw new Error(`"${field}" must name {{task}}`);
  checkPlaceholders(field, value);
  return value;
}

/** The `drop` command, which gets no `{{password}}`: it runs as the admin, never as the task's own user. */
function dropOf(value: unknown): string[] {
  const command = commandOf('drop', value);
  if (command.some((text) => text.includes('{{password}}'))) throw new Error('"drop" cannot use {{password}}');
  return command;
}

/** The `list` command, which asks about every task, so it knows neither one's name nor its password. */
function listOf(value: unknown): string[] {
  const command = programOf('list', value);
  checkPlaceholders('list', command, ['{{host}}', '{{port}}']);
  return command;
}

function envOf(value: unknown): Record<string, string> {
  const texts = envTexts(value);
  if (texts.length === 0) throw new Error('"env" must name at least one .env key the service sets');
  checkPlaceholders(
    'env',
    texts.map(([, text]) => text),
  );
  return Object.fromEntries(texts);
}

function checkPlaceholders(field: string, texts: readonly string[], known: readonly string[] = KNOWN): void {
  const unknown = texts.flatMap((text) => text.match(PLACEHOLDER) ?? []).find((found) => !known.includes(found));
  if (unknown !== undefined) throw new Error(`"${field}" has ${unknown}: it can use only ${known.join(', ')}`);
}
