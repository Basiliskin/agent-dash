# REST plus server-sent events, not GraphQL

The Next.js board talks to the NestJS server through plain REST for commands and queries, and receives live task events through server-sent events. With one user and one UI, GraphQL's main benefit, letting many clients choose their own query shape, goes unused, and its subscriptions add a WebSocket layer that a one-way event stream does not need. Next.js only draws the UI; every rule lives in NestJS.

The board calls the server through its own `/api`, which it forwards: see [0006](0006-board-forwards-api-to-server.md).
