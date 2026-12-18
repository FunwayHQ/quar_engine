/**
 * What the splat's scripts share: where things go and the browser.
 *
 * Everything goes to `$QUAR_SPLAT_OUT` (quar-splat in the system's temporary
 * folder unless set), never into the repository: the model as fetched
 * (`model/`), the views rendered of it with their cameras (`dataset/`),
 * Brush's source and build (`brush/`), what it trained (`trained/`) and the
 * SPZ made of that (`spz/`). Only the final .spz is copied into the site, by
 * hand (make-splat.sh says how).
 */
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(HERE, '..', '..', '..');
export const OUT = process.env.QUAR_SPLAT_OUT || path.join(os.tmpdir(), 'quar-splat');

const require = createRequire(path.join(REPO, 'tests', 'site', 'package.json'));
export const { chromium } = require('@playwright/test');

/** Chromium drawing with the Mac's graphics chip, through ANGLE's Metal (as tests/site/video/lib.mjs does). */
export const GPU_ARGS = ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu'];

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** Free space on the disk the outputs go to, in GB. */
export function freeGB(folder = OUT) {
  const line = execFileSync('df', ['-k', folder], { encoding: 'utf8' }).trim().split('\n').pop();
  return Number(line.split(/\s+/)[3]) / 1024 / 1024;
}

/** Stops the run where fewer than `least` GB would be left free. */
export function checkDisk(least = 5, folder = OUT) {
  const free = freeGB(folder);
  if (free < least) throw new Error(`only ${free.toFixed(1)} GB free on the disk: stopping before it fills`);
  return free;
}
