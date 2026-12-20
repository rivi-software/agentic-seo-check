/**
 * The modules the website's build imports as something other than code: the fonts of a shared
 * result's image (src/ui/share-image.ts), which webpack inlines as data: URLs
 * (site/next.config.ts), and resvg's WebAssembly, which draws it, as a compiled module.
 */
declare module "*.ttf" {
  const value: string;
  export default value;
}

declare module "*.wasm?module" {
  const value: WebAssembly.Module;
  export default value;
}
