// Guards the dictionaries (run by `pnpm lint`): UI text lives in src/app/i18n only, and every message is used.
import {readdirSync, readFileSync} from 'node:fs';
import {dirname, join, relative} from 'node:path';
import {fileURLToPath} from 'node:url';

const app = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'app');
const dictionaries = join(app, 'i18n');

/** Templates and implementation files (tests and declarations excluded). */
function sources(dir) {
    return readdirSync(dir, {withFileTypes: true}).flatMap((entry) => {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) {
            return path === dictionaries ? [] : sources(path);
        }
        return /\.(html|ts)$/.test(entry.name) && !/\.(spec|d)\.ts$/.test(entry.name) ? [path] : [];
    });
}

const files = sources(app).map((path) => ({path: relative(app, path), text: readFileSync(path, 'utf8')}));
/** Czech letters (the source language) inside a string literal; comments are skipped. */
const czechLiteral = /(["'`])[^"'\n`]*[áčďéěíňóřšťúůýž][^"'\n`]*\1/i;
const problems = [];

for (const {path, text} of files) {
    text.split('\n').forEach((line, index) => {
        const lineNo = `${path}:${index + 1}`;
        if (/^\s*(\/\/|\/?\*)/.test(line)) {
            return;
        }
        const hardcoded = path.endsWith('.html') ? /[áčďéěíňóřšťúůýž]/i.test(line) : czechLiteral.test(line);
        if (hardcoded) {
            problems.push(`${lineNo}: UI text outside i18n: ${line.trim()}`);
        }
    });
}

const czech = readFileSync(join(dictionaries, 'cs.ts'), 'utf8');
for (const [, key] of czech.matchAll(/^ {4}(\w+): /gm)) {
    const used = files.some(({text}) => text.includes(`'${key}'`));
    if (!used) {
        problems.push(`cs.ts: unused message ${key}`);
    }
}

if (problems.length > 0) {
    throw new Error(`i18n check failed:\n${problems.join('\n')}`);
}
