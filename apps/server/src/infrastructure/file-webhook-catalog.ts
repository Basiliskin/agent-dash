import { WebhookCatalog, type WebhookFile } from '../application/ports.js';
import { readCardFiles } from './card-files.js';

/**
 * Reads webhooks from `webhooks/<name>.json`. Never writes them. Each file holds the card each call makes, as a
 * schedule file does, and `secretEnv`: the server environment variable that holds the secret callers send. A file
 * that cannot be read, or whose secret is not set, is listed with the reason and refuses every call.
 */
export class FileWebhookCatalog extends WebhookCatalog {
  constructor(
    private readonly webhooksDir: string,
    private readonly repoPath: string,
    private readonly env: Record<string, string | undefined>,
  ) {
    super();
  }

  async list(): Promise<WebhookFile[]> {
    const files = await readCardFiles(this.webhooksDir, 'webhooks', this.repoPath, (name, fields) => {
      const secretEnv = fields.text('secretEnv');
      const secret = this.env[secretEnv] ?? '';
      if (secret === '') throw new Error(`its secret ${secretEnv} is not set in the server's environment`);
      return { name, secretEnv, secret, card: fields.card() };
    });
    return files.map((file) => ('item' in file ? { name: file.name, webhook: file.item } : file));
  }
}
