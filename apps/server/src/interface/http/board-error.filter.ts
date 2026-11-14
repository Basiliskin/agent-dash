import { Catch, HttpStatus, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import { CardNotFoundError, LessonNotFoundError } from '../../application/card-access.js';
import { UnknownAgentError, UnknownTemplateError } from '../../application/ports.js';
import { DomainError } from '../../domain/card.js';

interface JsonResponse {
  status(code: number): { json(body: unknown): void };
}

/** A missing card or lesson is 404; an agent that does not exist is 400; a move the rules forbid is 409. */
@Catch(CardNotFoundError, LessonNotFoundError, UnknownAgentError, UnknownTemplateError, DomainError)
export class BoardErrorFilter implements ExceptionFilter {
  catch(error: Error, host: ArgumentsHost): void {
    const status = statusOf(error);
    host.switchToHttp().getResponse<JsonResponse>().status(status).json({ statusCode: status, message: error.message });
  }
}

function statusOf(error: Error): HttpStatus {
  if (error instanceof CardNotFoundError || error instanceof LessonNotFoundError) return HttpStatus.NOT_FOUND;
  const unknown = error instanceof UnknownAgentError || error instanceof UnknownTemplateError;
  return unknown ? HttpStatus.BAD_REQUEST : HttpStatus.CONFLICT;
}
