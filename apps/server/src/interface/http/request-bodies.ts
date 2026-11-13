import { BadRequestException } from '@nestjs/common';

export interface CreateCardBody {
  readonly title: string;
  readonly goal: string;
  readonly repoPath?: string;
  readonly agent?: string;
}

/** Checks the body of `POST /cards`: a title and a goal, and optionally the repo to work on and the agent. */
export function parseCreateCardBody(body: unknown): CreateCardBody {
  const value = asObject(body);
  return {
    title: requiredText(value, 'title'),
    goal: requiredText(value, 'goal'),
    ...optionalText(value, 'repoPath'),
    ...optionalText(value, 'agent'),
  };
}

/** Checks the body of `POST /cards/:id/reject`: the comment for the agent. */
export function parseRejectCardBody(body: unknown): { comment: string } {
  return { comment: requiredText(asObject(body), 'comment') };
}

function asObject(body: unknown): Record<string, unknown> {
  return (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
}

/** The field when it is non-empty text; nothing when it is missing or empty. */
function optionalText<K extends string>(value: Record<string, unknown>, key: K): Partial<Record<K, string>> {
  const text = value[key];
  if (text === undefined || text === '') return {};
  if (typeof text !== 'string') throw new BadRequestException(`${key} must be text`);
  return { [key]: text } as Record<K, string>;
}

function requiredText(value: Record<string, unknown>, key: string): string {
  const text = value[key];
  if (typeof text !== 'string' || text.trim() === '') throw new BadRequestException(`${key} is required`);
  return text.trim();
}
