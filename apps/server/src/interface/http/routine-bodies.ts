import { BadRequestException } from '@nestjs/common';
import type { RoutineWriterMessage } from '@agent-board/events';

type Fields = Record<string, unknown>;

/** Checks the body of `POST /routines` and `/routines/trials`: a name, and beside it what the routine's file would hold. */
export function parseNewRoutineBody(body: unknown): { name: string; fields: Fields } {
  const { name, ...fields } = parseRoutineBody(body);
  if (typeof name !== 'string' || name.trim() === '') throw new BadRequestException('name is required');
  return { name: name.trim(), fields };
}

/** Checks the body of `PUT /routines/:name`: an object. What it holds is checked as the file's reader would. */
export function parseRoutineBody(body: unknown): Fields {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new BadRequestException('A routine must be an object');
  }
  return body as Fields;
}

/** Checks the body of `POST /routines/writer`: the talk so far, ending with the user's message, and any draft. */
export function parseRoutineWriterBody(body: unknown): { messages: RoutineWriterMessage[]; draft?: Fields } {
  const { messages, draft } = parseRoutineBody(body);
  if (!Array.isArray(messages) || !messages.every(isMessage) || messages.at(-1)?.from !== 'user') {
    throw new BadRequestException('messages must be a list of { from, text } that ends with the user’s');
  }
  return { messages, ...(draft === undefined ? {} : { draft: parseRoutineBody(draft) }) };
}

function isMessage(value: unknown): value is RoutineWriterMessage {
  if (typeof value !== 'object' || value === null) return false;
  const { from, text } = value as Fields;
  return (from === 'user' || from === 'writer') && typeof text === 'string' && text.trim() !== '';
}
