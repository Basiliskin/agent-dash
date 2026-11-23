import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { newTemplate, templateSaved, type NewTemplateInput } from '../domain/new-template.js';
import { CardAccess } from './card-access.js';
import { ChainPicker } from './new-cards.js';
import { TemplateCatalog, TriggerLog } from './ports.js';

/** Makes a new chain template from a chain the user composed in the New card dialog. */
export class CreateTemplateCommand {
  constructor(readonly input: NewTemplateInput) {}
}

/**
 * Checks the template against the names taken now and the agents there now, writes `templates/<name>.json`, then
 * records `template.saved`, as a new agent's folder is written before its event. It never changes a template that
 * exists.
 */
@CommandHandler(CreateTemplateCommand)
export class CreateTemplateHandler implements ICommandHandler<CreateTemplateCommand, void> {
  constructor(
    private readonly templates: TemplateCatalog,
    private readonly chains: ChainPicker,
    private readonly log: TriggerLog,
    private readonly cards: CardAccess,
  ) {}

  async execute({ input }: CreateTemplateCommand): Promise<void> {
    const taken = (await this.templates.list()).map((t) => t.name);
    const template = newTemplate(input, taken);
    await this.chains.tasks(template.name, { tasks: template.tasks });
    await this.templates.create(template);
    this.log.append(templateSaved(template, this.cards.context()));
  }
}
