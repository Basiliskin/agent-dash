// The check in playwright.json: exits 1, with the install command, when the browser playwright-mcp opens is missing.
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

// Ask the Playwright that playwright-mcp itself loads, so the path is the one it will look for.
const playwright = createRequire(join(process.cwd(), 'node_modules/@playwright/mcp/'))('playwright');
const browser = playwright.chromium.executablePath();
if (!existsSync(browser)) {
  console.log(
    `The browser is not installed (no ${browser}). In the board's folder, run: npx playwright install chromium`,
  );
  process.exit(1);
}
