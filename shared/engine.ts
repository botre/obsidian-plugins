import type { Plugin } from "obsidian";

/** Loads a heavy script from the plugin folder the first time it is needed. */
export function lazyEngine<T>(
  plugin: Plugin,
  validate: (value: unknown) => value is T,
  file = "engine.js",
): () => Promise<T> {
  let pending: Promise<T> | undefined;
  return () =>
    (pending ??= plugin.app.vault.adapter
      .read(`${plugin.manifest.dir}/${file}`)
      .then((code) => {
        const module: { exports: unknown } = { exports: {} };
        new Function("module", "exports", "require", code)(module, module.exports, require);
        if (!validate(module.exports)) throw new Error(`Unexpected exports in ${file}`);
        return module.exports;
      })
      .catch((error) => {
        pending = undefined;
        throw error;
      }));
}

export function hasMethods(value: unknown, ...names: string[]) {
  return (
    typeof value === "object" &&
    value !== null &&
    names.every((name) => typeof Reflect.get(value, name) === "function")
  );
}
