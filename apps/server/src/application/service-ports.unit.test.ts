import { describe, expect, it } from 'vitest';
import { ServiceCatalog, type ServiceFile } from './service-ports.js';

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
