import { describe, expect, it } from 'vitest';
import type { Service, ServiceFile } from './service-ports.js';
import { projectServices, serviceViews } from './services.js';

const MYSQL: Service = {
  name: 'mysql',
  description: 'MySQL 8.4',
  host: '127.0.0.1',
  port: 3306,
  admin: { as: 'MYSQL_PWD', value: 'top-secret' },
  create: ['mysql', '{{task}}'],
  drop: ['mysql', '{{task}}'],
  env: { DB_DATABASE: '{{task}}' },
};
const REDIS: Service = { name: 'redis', host: '127.0.0.1', port: 6380, drop: ['redis-cli', '{{task}}'], env: {} };
const FILES: ServiceFile[] = [
  { name: 'mysql', service: MYSQL },
  { name: 'redis', service: REDIS },
  { name: 'broken', problem: 'it is not JSON' },
];

describe('projectServices', () => {
  it('gives the services the project ticked, in its order', () => {
    expect(projectServices(FILES, ['redis', 'mysql'])).toEqual([REDIS, MYSQL]);
    expect(projectServices(FILES, [])).toEqual([]);
  });

  it('refuses a service whose file is broken or gone, so the task does not start without it', () => {
    expect(() => projectServices(FILES, ['broken'])).toThrow(
      "The project's service broken cannot be used: it is not JSON",
    );
    expect(() => projectServices(FILES, ['postgres'])).toThrow(
      "The project's service postgres cannot be used: there is no service file services/postgres.json",
    );
  });
});

describe('serviceViews', () => {
  it('lists each file with its description or problem, and never the admin login', () => {
    const views = serviceViews(FILES);
    expect(views).toEqual([
      { name: 'mysql', description: 'MySQL 8.4' },
      { name: 'redis' },
      { name: 'broken', problem: 'it is not JSON' },
    ]);
    expect(JSON.stringify(views)).not.toContain('top-secret');
  });
});
