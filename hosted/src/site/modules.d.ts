/**
 * The modules the Workers import as bytes, which `cf workers types` does not declare: the fonts of
 * a shared result's image (src/ui/share-image.ts), which site/wrangler.config.ts's rules bundle as
 * their bytes, and resvg's WebAssembly, which draws it, as a compiled module.
 */
declare module "*.ttf" {
  const value: ArrayBuffer;
  export default value;
}

declare module "*.wasm" {
  const value: WebAssembly.Module;
  export default value;
}
