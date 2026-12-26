import { describe, expect, it } from 'vitest';
import { Passwords, ServiceCatalog, ServiceServers, type ServiceFile, type ServiceRun } from './service-ports.js';

describe('ServiceCatalog', () => {
  it('is the port that lists every service file, usable or with its problem', async () => {
    class Listed extends ServiceCatalog {
      list(): Promise<ServiceFile[]> {
        const redis = { name: 'redis', host: '127.0.0.1', port: 6380, drop: ['redis-cli', '{{task}}'], env: {} };
        return Promise.resolve([
          { name: 'redis', service: redis },
          { name: 'broken', problem: 'it is not JSON' },
        ]);
      }
    }
    expect((await new Listed().list()).map((f) => f.name)).toEqual(['redis', 'broken']);
  });
});

describe('ServiceServers and Passwords', () => {
  it('are the ports that reach a service’s server and make a task’s password', async () => {
    class Answering extends ServiceServers {
      answers(host: string, port: number): Promise<boolean> {
        return Promise.resolve(host === '127.0.0.1' && port === 3306);
      }
      run(command: readonly string[]): Promise<ServiceRun> {
        return Promise.resolve(command.length === 0 ? { missing: true } : { ok: true });
      }
      lines(command: readonly string[]): Promise<readonly string[] | undefined> {
        return Promise.resolve(command.length === 0 ? undefined : ['task_a']);
      }
    }
    class Fixed extends Passwords {
      make(): string {
        return 'pw';
      }
    }
    const servers: ServiceServers = new Answering();
    expect(await servers.answers('127.0.0.1', 3306, 1)).toBe(true);
    expect(await servers.run([], {})).toEqual({ missing: true });
    expect(await servers.lines(['list'], {})).toEqual(['task_a']);
    expect(new Fixed().make()).toBe('pw');
  });
});
