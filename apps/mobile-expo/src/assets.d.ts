/** A bundled picture, as Metro hands it over: a number that `Image` takes as its `source`. */
declare module "*.png" {
  const source: number;
  export default source;
}
