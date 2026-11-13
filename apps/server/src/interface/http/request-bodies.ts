import { BadRequestException } from '@nestjs/common';

export interface CreateCardBody {
  readonly title: string;
  readonly goal: string;
  readonly repoPath?: string;
}

/** Checks the body of `POST /cards`: a title and a goal, and optionally the repo to work on. */
export function parseCreateCardBody(body: unknown): CreateCardBody {
  const value = asObject(body);
  const title = requiredText(value, 'title');
  const goal = requiredText(value, 'goal');
  const repoPath = value['repoPath'];
  if (repoPath === undefined || repoPath === '') return { title, goal };
  if (typeof repoPath !== 'string') throw new BadRequestException('repoPath must be text');
  return { title, goal, repoPath };
}

/** Checks the body of `POST /cards/:id/reject`: the comment for the agent. */
export function parseRejectCardBody(body: unknown): { comment: string } {
  return { comment: requiredText(asObject(body), 'comment') };
}

function asObject(body: unknown): Record<string, unknown> {
  return (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
}

function requiredText(value: Record<string, unknown>, key: string): string {
  const text = value[key];
  if (typeof text !== 'string' || text.trim() === '') throw new BadRequestException(`${key} is required`);
  return text.trim();
}
