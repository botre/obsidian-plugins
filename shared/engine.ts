import type { Plugin } from "obsidian";

/** Loads a heavy script from the plugin folder the first time it is needed. */
export function lazyEngine<T>(plugin: Plugin, file = "engine.js"): () => Promise<T> {
  let pending: Promise<T> | undefined;
  return () =>
    (pending ??= plugin.app.vault.adapter
      .read(`${plugin.manifest.dir}/${file}`)
      .then((code) => {
        const module = { exports: {} as T };
        new Function("module", "exports", "require", code)(module, module.exports, require);
        return module.exports;
      })
      .catch((error) => {
        pending = undefined;
        throw error;
      }));
}
