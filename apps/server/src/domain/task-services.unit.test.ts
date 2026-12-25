import { describe, expect, it } from 'vitest';
import { fillServiceTemplate, maskSecret, serviceFailure, taskDatabaseName } from './task-services.js';

const mysql = { service: 'mysql', host: '127.0.0.1', port: 3306 };

describe('taskDatabaseName', () => {
  it('is task_ and the first 16 hex digits of the id, without its dashes', () => {
    expect(taskDatabaseName('D334E7E8-f6c8-4c28-a8cd-f715d0533a59')).toBe('task_d334e7e8f6c84c28');
  });
});

describe('fillServiceTemplate', () => {
  it('fills every placeholder, each time it is there', () => {
    const values = { task: 'task_ab', password: 'pw', host: 'h', port: 3306 };
    expect(fillServiceTemplate("{{task}}@{{host}}:{{port}} '{{password}}' {{task}}", values)).toBe(
      "task_ab@h:3306 'pw' task_ab",
    );
  });
});

describe('maskSecret', () => {
  it('hides every copy of the secret', () => {
    expect(maskSecret('pw then pw', 'pw')).toBe('*** then ***');
  });

  it('leaves the text alone for an empty secret', () => {
    expect(maskSecret('text', '')).toBe('text');
  });
});

describe('serviceFailure', () => {
  it('tells a service that does not answer how to start it', () => {
    expect(serviceFailure({ kind: 'no-answer', ...mysql })).toBe(
      'The service mysql (services/mysql.json) does not answer on 127.0.0.1:3306. Start it with docker compose --env-file ~/.config/agent-board/env -f services/compose.yml up -d, or fix host and port in the file.',
    );
  });

  it('names a missing client, with its Homebrew formula when the path names one', () => {
    const program = '/opt/homebrew/opt/mysql-client@8.4/bin/mysql';
    expect(serviceFailure({ kind: 'missing-client', program, ...mysql })).toBe(
      `The service mysql (services/mysql.json) needs ${program}, which is not installed. Install it with brew install mysql-client@8.4, or fix the program in the file.`,
    );
    expect(serviceFailure({ kind: 'missing-client', program: 'redis-cli', ...mysql })).toContain(
      'needs redis-cli, which is not installed. Install it, or fix',
    );
  });

  it('shows the last lines a failed create printed, and what to check', () => {
    const output = 'one\ntwo\n\nERROR 1045: Access denied\nfour\n';
    expect(serviceFailure({ kind: 'command-failed', step: 'create', name: 'task_ab', output, ...mysql })).toBe(
      "The service mysql (services/mysql.json) on 127.0.0.1:3306 could not make the database task_ab: it said: two / ERROR 1045: Access denied / four. Check the admin login in the board's env file, and that the server on 127.0.0.1:3306 is the one the file means.",
    );
  });

  it('says a failed drop printed nothing when it did not', () => {
    expect(
      serviceFailure({ kind: 'command-failed', step: 'drop', name: 'task_ab', output: ' \n', ...mysql }),
    ).toContain('could not drop the old database task_ab: it printed nothing.');
  });
});
