declare module "virtual:emoji" {
  const entries: [emoji: string, names: string, keywords: string][];
  export default entries;
}
declare module "*.svg" {
  const source: string;
  export default source;
}
