/** Writes src/app/build-info.ts: version `YYYY.MM.DD.<run>` (CI run number, or 0 locally) plus short commit. */
import {execSync} from 'node:child_process';
import {appendFileSync, writeFileSync} from 'node:fs';

const now = new Date();
const date = now.toISOString().slice(0, 10).replaceAll('-', '.');
const run = process.env.GITHUB_RUN_NUMBER ?? '0';
const sha = (process.env.GITHUB_SHA ?? execSync('git rev-parse HEAD').toString().trim()).slice(0, 7);
const info = {version: `${date}.${run}`, commit: sha, builtAt: now.toISOString()};

const {version, commit, builtAt} = info;
writeFileSync(
    new URL('../src/app/build-info.ts', import.meta.url),
    `/** Build identification; overwritten by \`scripts/write-build-info.mjs\` during the deploy build. */
export const BuildInfo = {version: '${version}', commit: '${commit}', builtAt: '${builtAt}'};
`,
);
if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\n`);
}
