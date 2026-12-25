import { describe, expect, it } from 'vitest';
import { serviceLine } from './service-trace.js';

const onMysql = {
  id: 'e1',
  at: '2026-12-25T10:00:00.000Z',
  cardId: 'c1',
  actor: { kind: 'server' },
  taskId: 't1',
  agent: 'builder',
  from: 'done',
  to: 'done',
  service: 'mysql',
  name: 'task_0123456789abcdef',
  host: '127.0.0.1',
  port: 3306,
} as const;
const AT = 'task_0123456789abcdef on 127.0.0.1:3306';

describe('serviceLine', () => {
  it('says what was made, what was dropped, and why a drop failed', () => {
    const failed = { ...onMysql, type: 'task.service_drop_failed' } as const;
    expect(serviceLine({ ...onMysql, type: 'task.service_created' })).toBe(
      `Service mysql: ${AT}, made afresh for this run`,
    );
    expect(serviceLine({ ...onMysql, type: 'task.service_dropped' })).toBe(`Service mysql: dropped ${AT}`);
    expect(serviceLine({ ...failed, exitCode: 1, error: 'ERROR 1045: Access denied' })).toBe(
      `Service mysql: could not drop ${AT}: exit code 1, ERROR 1045: Access denied`,
    );
    expect(serviceLine({ ...failed, error: 'it did not answer' })).toBe(
      `Service mysql: could not drop ${AT}: it did not answer`,
    );
  });
});
