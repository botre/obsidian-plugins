import { Plugin, setIcon, type WorkspaceLeaf } from "obsidian";

export default class RevealPlugin extends Plugin {
  private buttons = new Set<HTMLElement>();

  onload() {
    const refresh = () =>
      this.app.workspace.getLeavesOfType("file-explorer").forEach((leaf) => this.addButton(leaf));
    this.app.workspace.onLayoutReady(refresh);
    this.registerEvent(this.app.workspace.on("layout-change", refresh));
    this.register(() => this.buttons.forEach((button) => button.remove()));
  }

  private addButton(leaf: WorkspaceLeaf) {
    const view = leaf.view;
    const bar = view.containerEl.querySelector<HTMLElement>(".nav-buttons-container");
    if (!bar || bar.querySelector(".botre-reveal")) return;
    const button = bar.createDiv({
      cls: "clickable-icon nav-action-button botre-reveal",
      attr: { "aria-label": "Reveal active file" },
    });
    setIcon(button, "locate-fixed");
    button.addEventListener("click", () => {
      const file = this.app.workspace.getActiveFile();
      if (file && "revealInFolder" in view && typeof view.revealInFolder === "function")
        view.revealInFolder(file);
    });
    this.buttons.add(button);
  }
}
