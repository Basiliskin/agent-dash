import { describe, expect, it } from 'vitest';
import { appLines } from './app-prompt.js';

const PHP = 'Start `php artisan serve --port={{port}}`, then open http://localhost:{{port}}.';

describe('appLines', () => {
  it('gives an npm example when no toolchain says how to start the app', () => {
    const lines = [
      'Your port is 4517. Your browser tools can open only http://localhost:4517 and http://127.0.0.1:4517.',
      'To look at the app, start it from your working folder on port 4517, in the background with its output',
      'sent to a file outside that folder (for example `PORT=4517 npm run dev > "$TMPDIR/app.log" 2>&1 &`),',
      'then wait until it answers.',
      'Use a plain `&`, not `nohup`: the sandbox refuses it with "can\'t detach from console".',
      'Leave it running: whenever your session ends, a question included, the board stops all you started, so the port',
      'is free when the answers bring you back. Never ask the user to stop a process or free a port; to restart the app',
      'another way when you cannot stop it, ask a question recommending "Go on", and start it anew when you resume.',
    ];
    expect(appLines(4517)).toEqual(lines);
    expect(appLines(4517, [])).toEqual(lines);
  });

  it('gives a toolchain’s hint in place of the npm example, with the port filled in, and keeps the other rules', () => {
    const text = appLines(4517, [PHP]).join('\n');
    expect(text).toContain('- Start `php artisan serve --port=4517`, then open http://localhost:4517.');
    expect(text).not.toContain('{{port}}');
    expect(text).not.toContain('npm run dev');
    expect(text).toContain('Your port is 4517.');
    expect(text).toContain('If none of these fits this app, start it the way its own files say, on the same port.');
    expect(text).toContain('Use a plain `&`, not `nohup`');
    expect(text).toContain('Never ask the user to stop a process or free a port;');
  });

  it('lists several hints in the order given', () => {
    const hints = appLines(4517, ['b on {{port}}', 'a on {{port}}']).filter((line) => line.startsWith('- '));
    expect(hints).toEqual(['- b on 4517', '- a on 4517']);
  });
});
