import { CommandHandler, QueryHandler, type ICommandHandler, type IQueryHandler } from '@nestjs/cqrs';
import type { CardId, WebhookView } from '@agent-board/events';
import { openWebhookCard, sameSecret, skipWebhookCall, webhookGoal } from '../domain/webhook-calls.js';
import { CardAccess } from './card-access.js';
import { madeCards, specView } from './made-cards.js';
import { NewCards } from './new-cards.js';
import { WebhookCatalog, type Webhook, type WebhookFile } from './ports.js';
import { TaskScheduler } from './task-scheduler.js';

/** No file under `webhooks/` has this name. */
export class UnknownWebhookError extends Error {
  override readonly name = 'UnknownWebhookError';
  constructor(webhook: string) {
    super(`There is no webhook named ${webhook}`);
  }
}

/** The call cannot be taken: the secret is wrong, or the webhook's file has a problem. */
export class WebhookRefusedError extends Error {
  override readonly name = 'WebhookRefusedError';
  constructor(
    message: string,
    readonly reason: 'secret' | 'file',
  ) {
    super(message);
  }
}

/** What a call did: made a card, now in Ready, or was skipped because the webhook's previous card is not Done. */
export interface WebhookOutcome {
  readonly outcome: 'made' | 'skipped';
  readonly cardId: CardId;
}

/** A local program calls a webhook with its secret and, optionally, text for the card's goal. */
export class CallWebhookCommand {
  constructor(
    readonly name: string,
    readonly secret: string,
    readonly text: string,
  ) {}
}

/** Takes webhook calls: checks the secret, then makes the webhook's card in Ready or records the skip. */
@CommandHandler(CallWebhookCommand)
export class CallWebhookHandler implements ICommandHandler<CallWebhookCommand, WebhookOutcome> {
  /** Calls are taken one at a time, so two at once never both find no open card and make two. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly catalog: WebhookCatalog,
    private readonly newCards: NewCards,
    private readonly cards: CardAccess,
    private readonly scheduler: TaskScheduler,
  ) {}

  execute(command: CallWebhookCommand): Promise<WebhookOutcome> {
    const next = this.queue.then(() => this.take(command.name, command.secret, command.text));
    this.queue = next.catch(() => undefined);
    return next;
  }

  private async take(name: string, secret: string, text: string): Promise<WebhookOutcome> {
    const webhook = usable(await findFile(this.catalog, name), secret);
    if (this.newCards.specProblem(webhook.card) !== undefined) throw new WebhookRefusedError(FILE_PROBLEM, 'file');
    const open = openWebhookCard(name, this.cards.all());
    const ctx = this.cards.context();
    if (open) {
      this.cards.save(skipWebhookCall(open, ctx.at, ctx));
      return { outcome: 'skipped', cardId: open.id };
    }
    const card = { ...webhook.card, goal: webhookGoal(webhook.card.goal, text) };
    const ready = this.cards.save(
      await this.newCards.readyChange(card, { webhookCall: { webhook: name, calledAt: ctx.at } }),
    );
    this.scheduler.fill();
    return { outcome: 'made', cardId: ready.id };
  }
}

async function findFile(catalog: WebhookCatalog, name: string): Promise<WebhookFile> {
  const file = (await catalog.list()).find((f) => f.name === name);
  if (!file) throw new UnknownWebhookError(name);
  return file;
}

const FILE_PROBLEM = 'This webhook cannot take calls now; the board’s Schedules page says why';

/** A broken file's reason is shown on the board, never to a caller, who may not know the secret. */
function usable(file: WebhookFile, secret: string): Webhook {
  if ('problem' in file) {
    throw new WebhookRefusedError(FILE_PROBLEM, 'file');
  }
  if (!sameSecret(file.webhook.secret, secret)) throw new WebhookRefusedError('Wrong or missing secret', 'secret');
  return file.webhook;
}

/** Every webhook file, with its newest card and anything stopping it. */
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- a query without parameters is still its own type for the bus
export class GetWebhooksQuery {}

@QueryHandler(GetWebhooksQuery)
export class GetWebhooksHandler implements IQueryHandler<GetWebhooksQuery, WebhookView[]> {
  constructor(
    private readonly catalog: WebhookCatalog,
    private readonly cards: CardAccess,
    private readonly newCards: NewCards,
  ) {}

  async execute(): Promise<WebhookView[]> {
    const cards = this.cards.all();
    return (await this.catalog.list()).map((file) => {
      if ('problem' in file) {
        return { name: file.name, title: '', goal: '', work: 'repo', cards: [], problem: file.problem };
      }
      const { name, secretEnv, secret, card } = file.webhook;
      const made = cards.filter((c) => c.webhook?.name === name);
      const problem = this.newCards.specProblem(card);
      return {
        name,
        ...specView(card),
        ...(secretEnv === undefined ? { secret } : { secretEnv }),
        cards: madeCards(made, (id) => this.cards.history(id)),
        ...(problem === undefined ? {} : { problem }),
      };
    });
  }
}
