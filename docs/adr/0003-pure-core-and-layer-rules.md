# A pure core, enforced by machine, with Nest decorators allowed in application

Server code is split into domain, application, infrastructure and interface layers, and board display logic sits in `apps/board/lib`. The layer rules are enforced by dependency-cruiser (`.dependency-cruiser.cjs`), and the purity rules (no clock, randomness, I/O or `process` in core code) by ESLint. Core code needs 100% unit-test coverage; adapters need 90% through integration and e2e tests. The point is that the logic that decides what happens to cards and tasks is deterministic and fully testable without Claude Code, a database or a clock.

## Considered Options

- **Application free of Nest too**, with Nest handlers wrapping plain application classes: rejected for v0. It doubles the classes for every command. Application may import only `@nestjs/common` and `@nestjs/cqrs`, for decorators; handlers are still constructed with fakes in unit tests.
- **Layer rules in ESLint (`import/no-restricted-paths`)**: rejected because the import resolver does not support ESLint 10. One tool owns import rules and another owns code rules.
- **100% coverage everywhere**: rejected; it rewards tests written only to cover framework wiring. The excluded wiring files are listed by name in `vitest.config.ts`.
