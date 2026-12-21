// Minimal typings for the samples test (core has no @types/node).
declare module 'node:fs' {
    export function readdirSync(path: string | URL): Array<string>;
    export function readFileSync(path: string | URL, encoding: 'utf8'): string;
}

// biome-ignore lint/style/useNamingConvention: mirrors the global `URL` class name
declare class URL {
    public constructor(input: string, base?: string | URL);
}
interface ImportMeta {
    url: string;
}
