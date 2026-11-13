# CQRS with state tables plus an append-only event log, not full event sourcing

The NestJS server separates commands from queries, keeps current state for cards and tasks in ordinary SQLite tables, and appends one event to an append-only log in the same transaction as every state change. This keeps the product's rule that nothing happens without an event, without the cost of full event sourcing: rebuilding state from events, versioning events, and keeping projections in sync. Because every change is already recorded as an event, moving to full event sourcing later stays possible.

## Considered Options

- **Full event sourcing**: rejected for v0. It makes "what happened" airtight, but it multiplies the work for a single-user tool.
- **Plain CRUD with logging on the side**: rejected. Events written outside the state transaction can go missing, which breaks the observability principle.
