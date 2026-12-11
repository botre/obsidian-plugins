import { MarkdownRenderChild, type Plugin } from "obsidian";

type Cleanup = (() => void) | void;

/** Registers a code block whose renderer may return a cleanup function. Failures show in place of the block. */
export function registerBlock(
  plugin: Plugin,
  language: string,
  render: (source: string, el: HTMLElement) => Promise<Cleanup> | Cleanup,
) {
  plugin.registerMarkdownCodeBlockProcessor(language, async (source, el, context) => {
    const child = new MarkdownRenderChild(el);
    let cleanup: Cleanup;
    let gone = false;
    child.register(() => {
      gone = true;
      cleanup?.();
    });
    context.addChild(child);
    try {
      cleanup = await render(source, el);
      if (gone) cleanup?.();
    } catch (error) {
      el.empty();
      el.createEl("pre", {
        cls: "mod-warning",
        text: error instanceof Error ? error.message : String(error),
      });
    }
  });
}
