declare module '*.html' {
    const content: string;
    // biome-ignore lint/style/noDefaultExport: the module shape of imported `.html` files
    export default content;
}
