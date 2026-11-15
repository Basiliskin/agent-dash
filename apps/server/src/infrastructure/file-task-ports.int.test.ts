import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FileTaskPorts, stopListeners } from './file-task-ports.js';

const answers = (port: number) =>
  fetch(`http://127.0.0.1:${String(port)}`).then(
    () => true,
    () => false,
  );

describe(FileTaskPorts.name, () => {
  it('gives a task a free port once, and the same one every time after, even from a new instance', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'ports-'));
    const port = await new FileTaskPorts(dataDir).portFor('t1');
    expect(port).toBeGreaterThan(0);
    expect(await new FileTaskPorts(dataDir).portFor('t1')).toBe(port);
    expect(await new FileTaskPorts(dataDir).portFor('t2')).not.toBe(0);
  });

  it('picks a new port when the kept one cannot be read', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'ports-'));
    mkdirSync(join(dataDir, 'ports'));
    writeFileSync(join(dataDir, 'ports', 't1'), 'nonsense');
    expect(await new FileTaskPorts(dataDir).portFor('t1')).toBeGreaterThan(0);
  });
});

describe('stopListeners', () => {
  it('stops the app that still listens on the port, and does nothing when none does', async () => {
    const port = await new FileTaskPorts(mkdtempSync(join(tmpdir(), 'ports-'))).portFor('t1');
    const app = `require('node:http').createServer((q, s) => s.end('app')).listen(${String(port)}, '127.0.0.1')`;
    const child = spawn(process.execPath, ['-e', app], { stdio: 'ignore' });
    await expect.poll(() => answers(port), { timeout: 5000 }).toBe(true);
    await stopListeners(port);
    await expect.poll(() => answers(port), { timeout: 5000 }).toBe(false);
    expect(child.signalCode ?? 'SIGTERM').toBe('SIGTERM');
    await stopListeners(port);
  });
});
