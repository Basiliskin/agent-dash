import { randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { TriggerFields } from '@agent-board/events';
import { WebhookCatalog, type WebhookFile } from '../application/ports.js';
import { cardJson, readCardFiles, removeCardFile, writeCardFile } from './card-files.js';

/**
 * Webhooks in `webhooks/<name>.json`, written by hand or from the Schedules page. Each file holds the card each call
 * makes, as a schedule file does. A hand-written one may name `secretEnv`: the server environment variable holding
 * the secret callers send. Without it, the board keeps the secret itself, in a file of its own under `secretsDir`,
 * never in the repo. A file that cannot be read, or whose secret is missing, is listed with the reason and refuses
 * every call.
 */
export class FileWebhookCatalog extends WebhookCatalog {
  constructor(
    private readonly webhooksDir: string,
    private readonly repoPath: string,
    private readonly env: Record<string, string | undefined>,
    private readonly secretsDir: string,
  ) {
    super();
  }

  async list(): Promise<WebhookFile[]> {
    const kept = await this.keptSecrets();
    const files = await readCardFiles(this.webhooksDir, 'webhooks', this.repoPath, (name, fields) => {
      const secretEnv = fields.optional('secretEnv');
      const secret = (secretEnv === undefined ? kept.get(name) : this.env[secretEnv]) ?? '';
      if (secret === '') {
        throw new Error(
          secretEnv === undefined
            ? 'it has no secret yet: make one on the Schedules page'
            : `its secret ${secretEnv} is not set in the server's environment`,
        );
      }
      return { name, ...(secretEnv === undefined ? {} : { secretEnv }), secret, card: fields.card() };
    });
    return files.map((file) => ('item' in file ? { name: file.name, webhook: file.item } : file));
  }

  async save(name: string, fields: TriggerFields, given?: string | null): Promise<void> {
    const secretEnv = given === null ? undefined : (given ?? (await this.secretEnv(name)));
    const json = { ...(secretEnv === undefined ? {} : { secretEnv }), ...cardJson(fields) };
    await writeCardFile(this.webhooksDir, name, json, (read) => read.card());
  }

  async remove(name: string): Promise<void> {
    await removeCardFile(this.webhooksDir, name);
    await rm(this.secretPath(name), { force: true });
  }

  async makeSecret(name: string): Promise<string> {
    const secret = randomBytes(24).toString('base64url');
    await this.keepSecret(name, secret);
    return secret;
  }

  async keepSecret(name: string, secret: string): Promise<void> {
    await mkdir(this.secretsDir, { recursive: true, mode: 0o700 });
    await writeFile(this.secretPath(name), secret, { mode: 0o600 });
  }

  async secretEnv(name: string): Promise<string | undefined> {
    const json = await readFile(join(this.webhooksDir, `${name}.json`), 'utf8')
      .then((text) => JSON.parse(text) as unknown)
      .catch(() => undefined);
    const value =
      typeof json === 'object' && json !== null ? (json as Record<string, unknown>)['secretEnv'] : undefined;
    return typeof value === 'string' ? value : undefined;
  }

  private async keptSecrets(): Promise<Map<string, string>> {
    const names = await readdir(this.secretsDir).catch(() => []);
    const secrets = await Promise.all(
      names.map(async (name) => [name, (await readFile(join(this.secretsDir, name), 'utf8')).trim()] as const),
    );
    return new Map(secrets.filter(([, secret]) => secret !== ''));
  }

  private secretPath(name: string): string {
    if (name.includes('/') || name.startsWith('.')) throw new Error(`${name} cannot be a file name`);
    return join(this.secretsDir, name);
  }
}
