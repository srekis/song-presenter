/* global console, process, URL */
// Runs the Firestore rules tests inside the emulator. The emulator needs Java;
// without it (e.g. a local machine) the tests are skipped with a message, CI has Java.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const java = spawnSync('java', ['-version'], { stdio: 'ignore' });
if (java.error || java.status !== 0) {
  console.warn('[rules-tests] SKIPPED: Java not found on PATH, the Firestore emulator cannot run.');
  process.exit(0);
}

const result = spawnSync(
  'pnpm',
  [
    'exec',
    'firebase',
    'emulators:exec',
    '--only',
    'firestore',
    '--project',
    'song-presenter',
    'pnpm --filter @song-presenter/rules-tests exec vitest run',
  ],
  { stdio: 'inherit', cwd: fileURLToPath(new URL('../../..', import.meta.url)) },
);
process.exit(result.status ?? 1);
