import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';

const MODULE_NAMES = ['playwright-chromium', 'playwright', 'playwright-core'];

function tryRequire(req, modName) {
  try {
    const pw = req(modName);
    if (pw?.chromium) return pw.chromium;
  } catch {
    // ignore and continue searching
  }
  return null;
}

function getGlobalNodeModules() {
  const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  try {
    return execFileSync(npmBin, ['root', '-g'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5000,
    }).trim();
  } catch {
    return null;
  }
}

/**
 * Resolve Playwright's `chromium` launcher without any hardcoded host paths.
 * Search order:
 *   1. process.env.PLAYWRIGHT_MODULE (explicit; relative paths resolved from process.cwd(); fails fast if invalid)
 *   2. Skill's own directory / ancestors (import.meta.url)
 *   3. Caller's working directory (process.cwd())
 *   4. Global npm root (`npm root -g`)
 */
export function loadPlaywright() {
  const selfReq = createRequire(import.meta.url);

  // 1. Explicit env var — resolve relative paths from process.cwd() and fail fast with cause
  if (process.env.PLAYWRIGHT_MODULE) {
    const spec = process.env.PLAYWRIGHT_MODULE;
    const resolved =
      spec.startsWith('.') || spec.includes('/') || spec.includes('\\')
        ? path.resolve(process.cwd(), spec)
        : spec;
    try {
      const pw = selfReq(resolved);
      if (pw?.chromium) return pw.chromium;
      throw new Error(`Module "${resolved}" does not export a Playwright chromium launcher`);
    } catch (err) {
      throw new Error(`Failed to load PLAYWRIGHT_MODULE="${spec}" (resolved: "${resolved}"): ${err.message}`, { cause: err });
    }
  }

  // 2. Skill's own resolution chain
  for (const name of MODULE_NAMES) {
    const found = tryRequire(selfReq, name);
    if (found) return found;
  }

  // 3. Caller's process.cwd() resolution chain
  try {
    const cwdReq = createRequire(path.join(process.cwd(), 'package.json'));
    for (const name of MODULE_NAMES) {
      const found = tryRequire(cwdReq, name);
      if (found) return found;
    }
  } catch {
    // ignore invalid cwd
  }

  // 4. Global npm root (`npm root -g`)
  const globalRoot = getGlobalNodeModules();
  if (globalRoot) {
    for (const name of MODULE_NAMES) {
      const found = tryRequire(selfReq, path.join(globalRoot, name));
      if (found) return found;
    }
  }

  throw new Error(
    [
      'Playwright is not installed or could not be resolved.',
      'Install it using one of the following methods:',
      '  1. In your project: npm install -D playwright-chromium && npx playwright install chromium',
      '  2. Globally:        npm install -g playwright-chromium && npx playwright install chromium',
      '  3. Existing copy:   PLAYWRIGHT_MODULE=/path/to/node_modules/playwright-chromium node ...',
    ].join('\n'),
  );
}
