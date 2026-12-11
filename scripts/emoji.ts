import type { Plugin } from "esbuild";
import { gemoji } from "gemoji";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

// Three sources of keywords, so that searching by meaning finds more.
const readJson = (path: string) => JSON.parse(readFileSync(require.resolve(path), "utf8"));
const plain = (text: string) => text.replaceAll("\uFE0F", "");
const keywords = new Map<string, string[]>();
const addKeywords = (emoji: string, words: string[] = []) =>
  keywords.set(plain(emoji), [...(keywords.get(plain(emoji)) ?? []), ...words]);
for (const [emoji, words] of Object.entries<string[]>(readJson("emojilib"))) addKeywords(emoji, words);
for (const { emoji, tags } of readJson("emojibase-data/en/data.json")) addKeywords(emoji, tags);

/** Gives the emoji plugin its data, as `virtual:emoji`. */
export const emoji: Plugin = {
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
