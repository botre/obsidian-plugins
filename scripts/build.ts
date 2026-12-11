import { build, type Plugin } from "esbuild";
import { gemoji } from "gemoji";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

// Usage: node scripts/build.ts [vault]
const vault = process.argv[2];
const require = createRequire(import.meta.url);

// Three sources of keywords, so that searching by meaning finds more.
const readJson = (path: string) => JSON.parse(readFileSync(require.resolve(path), "utf8"));
const plain = (text: string) => text.replaceAll("\uFE0F", "");
const keywords = new Map<string, string[]>();
const addKeywords = (emoji: string, words: string[] = []) =>
  keywords.set(plain(emoji), [...(keywords.get(plain(emoji)) ?? []), ...words]);
for (const [emoji, words] of Object.entries<string[]>(readJson("emojilib"))) addKeywords(emoji, words);
for (const { emoji, tags } of readJson("emojibase-data/en/data.json")) addKeywords(emoji, tags);

const emoji: Plugin = {
  name: "emoji",
  setup(b) {
    b.onResolve({ filter: /^virtual:emoji$/ }, ({ path }) => ({ path, namespace: "emoji" }));
    b.onLoad({ filter: /.*/, namespace: "emoji" }, () => ({
      loader: "json",
      contents: JSON.stringify(
        gemoji.map((g) => [
          g.emoji,
          g.names.join(" "),
          [
            ...new Set(
              [...g.tags, g.description, ...(keywords.get(plain(g.emoji)) ?? [])].flatMap((words) =>
                words.toLowerCase().split(/[ _]+/),
              ),
            ),
          ].join(" "),
        ]),
      ),
    }));
  },
};

rmSync("dist", { recursive: true, force: true });

for (const name of readdirSync("plugins")) {
  const from = join("plugins", name);
  const { id } = JSON.parse(readFileSync(join(from, "manifest.json"), "utf8"));
  const out = join("dist", id);
  mkdirSync(out, { recursive: true });
  const engine = ["engine.ts", "engine.js"].map((f) => join(from, f)).find((f) => existsSync(f));
  for (const [entry, file] of [
    [join(from, "main.ts"), "main.js"],
    [engine, "engine.js"],
  ])
    if (entry)
      await build({
        entryPoints: [entry],
        outfile: join(out, file!),
        bundle: true,
        minify: true,
        format: name === "tikz" && file === "engine.js" ? "iife" : "cjs",
        target: "es2022",
        loader: { ".svg": "text" },
        external: ["obsidian", "@codemirror/*"],
        define: { global: "globalThis", "process.env.NODE_ENV": '"production"' },
        inject: name === "tikz" && file === "engine.js" ? [join(from, "buffer.ts")] : [],
        alias: name === "tikz" ? { buffer: "buffer/" } : {},
        plugins: [emoji],
        logLevel: "warning",
      });
  for (const file of ["manifest.json", "styles.css"])
    if (existsSync(join(from, file))) cpSync(join(from, file), join(out, file));
  if (name === "tikz") {
    const root = join(dirname(require.resolve("node-tikzjax")), "..");
    cpSync(join(root, "tex"), join(out, "tex"), { recursive: true });
    cpSync(join(root, "css/bakoma/ttf"), join(out, "fonts"), { recursive: true });
  }
  console.log(`${id}: ${Math.round(statSync(join(out, "main.js")).size / 1024)} KB at startup`);
}

if (vault) {
  const config = join(vault, ".obsidian");
  if (!existsSync(config)) throw new Error(`${vault} is not an Obsidian vault`);
  cpSync("dist", join(config, "plugins"), { recursive: true });
  cpSync("themes", join(config, "themes"), { recursive: true });
}
