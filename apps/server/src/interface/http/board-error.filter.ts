import { Catch, HttpStatus, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import { CardNotFoundError } from '../../application/card-access.js';
import { DomainError } from '../../domain/card.js';

interface JsonResponse {
  status(code: number): { json(body: unknown): void };
}

/** A missing card is 404; a move the rules forbid is 409. */
@Catch(CardNotFoundError, DomainError)
export class BoardErrorFilter implements ExceptionFilter {
  catch(error: CardNotFoundError | DomainError, host: ArgumentsHost): void {
    const status = error instanceof CardNotFoundError ? HttpStatus.NOT_FOUND : HttpStatus.CONFLICT;
    host.switchToHttp().getResponse<JsonResponse>().status(status).json({ statusCode: status, message: error.message });
  }
}
