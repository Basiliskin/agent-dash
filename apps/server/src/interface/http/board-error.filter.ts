import { Catch, HttpStatus, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import { CardNotFoundError } from '../../application/card-access.js';
import { UnknownAgentError } from '../../application/ports.js';
import { DomainError } from '../../domain/card.js';

interface JsonResponse {
  status(code: number): { json(body: unknown): void };
}

/** A missing card is 404; an agent that does not exist is 400; a move the rules forbid is 409. */
@Catch(CardNotFoundError, UnknownAgentError, DomainError)
export class BoardErrorFilter implements ExceptionFilter {
  catch(error: CardNotFoundError | UnknownAgentError | DomainError, host: ArgumentsHost): void {
    const status = statusOf(error);
    host.switchToHttp().getResponse<JsonResponse>().status(status).json({ statusCode: status, message: error.message });
  }
}

function statusOf(error: Error): HttpStatus {
  if (error instanceof CardNotFoundError) return HttpStatus.NOT_FOUND;
  return error instanceof UnknownAgentError ? HttpStatus.BAD_REQUEST : HttpStatus.CONFLICT;
}
