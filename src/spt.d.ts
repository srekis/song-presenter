declare module '*.spt' {
    const source: string;
    // biome-ignore lint/style/noDefaultExport: the module shape of imported `.spt` files
    export default source;
}
