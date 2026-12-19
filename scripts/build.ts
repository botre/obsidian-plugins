import { build } from "esbuild";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { emoji } from "./emoji.ts";

// Usage: node scripts/build.ts [vault]
const vault = process.argv[2];
const require = createRequire(import.meta.url);

rmSync("dist", { recursive: true, force: true });

for (const name of readdirSync("plugins")) {
  const from = join("plugins", name);
  const { id } = JSON.parse(readFileSync(join(from, "manifest.json"), "utf8"));
  const out = join("dist", id);
  mkdirSync(out, { recursive: true });
  const engine = ["engine.ts", "engine.js"].map((f) => join(from, f)).find((f) => existsSync(f));
  // More engines, named like engine.chords.ts, load on their own.
  const more = readdirSync(from)
    .filter((f) => /^engine\.\w+\.ts$/.test(f))
    .map((f) => [join(from, f), f.replace(/ts$/, "js")] as const);
  for (const [entry, file] of [[join(from, "main.ts"), "main.js"], [engine, "engine.js"], ...more] as const)
    if (entry)
      await build({
        entryPoints: [entry],
        outfile: join(out, file),
        bundle: true,
        minify: true,
        format: name === "tikz" && file === "engine.js" ? "iife" : "cjs",
        target: "es2022",
        loader: { ".svg": "text" },
        external: ["obsidian", "@codemirror/*", "node:*", "sherpa-onnx-node"],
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
  if (name === "dictation") copySherpa(out);
  console.log(`${id}: ${Math.round(statSync(join(out, "main.js")).size / 1024)} KB at startup`);
}

if (vault) {
  const config = join(vault, ".obsidian");
  if (!existsSync(config)) throw new Error(`${vault} is not an Obsidian vault`);
  cpSync("dist", join(config, "plugins"), { recursive: true });
  cpSync("themes", join(config, "themes"), { recursive: true });
}

/** Native code cannot be bundled, so it is copied with the package for this system. */
function copySherpa(out: string) {
  const to = join(out, "node_modules");
  mkdirSync(to);
  // A vault can be a Git repository, and this is too big for it.
  writeFileSync(join(to, ".gitignore"), "*\n");
  // Node.js runs engine.js by itself, and looks here to know what kind of module it is.
  writeFileSync(join(out, "package.json"), '{ "type": "commonjs" }\n');
  const root = realpathSync(dirname(require.resolve("sherpa-onnx-node")));
  const { optionalDependencies } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  for (const name of ["sherpa-onnx-node", ...Object.keys(optionalDependencies)]) {
    const from = join(root, "..", name);
    if (existsSync(from)) cpSync(realpathSync(from), join(to, name), { recursive: true });
  }
}
