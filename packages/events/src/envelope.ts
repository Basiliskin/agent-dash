/** The fields every event carries, and the shapes of column and status transitions. Types only. */

import type { Actor, CardColumn, CardId, EventId, IsoTimestamp, TaskId, AgentName, TaskStatus } from './base.js';

// ---------------------------------------------------------------------------
// Event envelope
// ---------------------------------------------------------------------------

/** Fields every event carries. `type` is the discriminant. */
export interface EventBase<TType extends string, TActor extends Actor> {
  id: EventId;
  type: TType;
  at: IsoTimestamp;
  cardId: CardId;
  actor: TActor;
}

/** A card moving from one column to another. */
export interface CardTransition<
  TType extends string,
  TFrom extends CardColumn,
  TTo extends CardColumn,
  TActor extends Actor,
> extends EventBase<TType, TActor> {
  from: TFrom;
  to: TTo;
}

/** A task changing status. */
export interface TaskTransition<
  TType extends string,
  TFrom extends TaskStatus,
  TTo extends TaskStatus,
  TActor extends Actor,
> extends EventBase<TType, TActor> {
  taskId: TaskId;
  agent: AgentName;
  from: TFrom;
  to: TTo;
}

export type UserActor = Extract<Actor, { kind: 'user' }>;
export type ServerActor = Extract<Actor, { kind: 'server' }>;
export type AgentActor = Extract<Actor, { kind: 'agent' }>;
