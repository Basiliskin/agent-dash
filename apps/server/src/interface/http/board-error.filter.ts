import { Catch, HttpStatus, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import { AttachmentNotFoundError } from '../../application/attachments.js';
import { CardNotFoundError, LessonNotFoundError } from '../../application/card-access.js';
import {
  GitHubError,
  MergeRefusedError,
  PushFailedError,
  UnknownAgentError,
  UnknownTemplateError,
  WorkFileNotFoundError,
} from '../../application/ports.js';
import { ProjectNotFoundError } from '../../application/projects.js';
import { BriefingNotFoundError } from '../../application/routines/briefing-commands.js';
import { RoutineNotFoundError } from '../../application/routines/routine-runner.js';
import { TrialNotFoundError } from '../../application/routines/routine-trials.js';
import { TaskFileNotFoundError } from '../../application/task-files.js';
import { TriggerNotFoundError } from '../../application/trigger-commands.js';
import { DomainError } from '../../domain/card.js';

interface JsonResponse {
  status(code: number): { json(body: unknown): void };
}

/**
 * A missing card, attachment, lesson, project, folder file, task file, schedule, webhook, routine, briefing or trial is 404; an agent that does not exist is 400; a push git refused, or
 * git or gh failing on GitHub's side, is 502; a move the rules forbid, or a merge GitHub refused, is 409.
 */
@Catch(
  AttachmentNotFoundError,
  CardNotFoundError,
  LessonNotFoundError,
  ProjectNotFoundError,
  WorkFileNotFoundError,
  TaskFileNotFoundError,
  TriggerNotFoundError,
  RoutineNotFoundError,
  TrialNotFoundError,
  BriefingNotFoundError,
  UnknownAgentError,
  UnknownTemplateError,
  DomainError,
  PushFailedError,
  MergeRefusedError,
  GitHubError,
)
export class BoardErrorFilter implements ExceptionFilter {
  catch(error: Error, host: ArgumentsHost): void {
    const status = statusOf(error);
    host.switchToHttp().getResponse<JsonResponse>().status(status).json({ statusCode: status, message: error.message });
  }
}

function statusOf(error: Error): HttpStatus {
  const missing = [
    AttachmentNotFoundError,
    CardNotFoundError,
    LessonNotFoundError,
    ProjectNotFoundError,
    WorkFileNotFoundError,
    TaskFileNotFoundError,
    TriggerNotFoundError,
    RoutineNotFoundError,
    TrialNotFoundError,
    BriefingNotFoundError,
  ].some((type) => error instanceof type);
  if (missing) return HttpStatus.NOT_FOUND;
  if (error instanceof PushFailedError || error instanceof GitHubError) return HttpStatus.BAD_GATEWAY;
  const unknown = error instanceof UnknownAgentError || error instanceof UnknownTemplateError;
  return unknown ? HttpStatus.BAD_REQUEST : HttpStatus.CONFLICT;
}
