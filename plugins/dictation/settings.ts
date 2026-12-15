import { PluginSettingTab, Setting } from "obsidian";
import type DictationPlugin from "./main";

export interface Settings {
  engine: "sherpa" | "command";
  /** The folder of a streaming model for sherpa-onnx. */
  model: string;
  node: string;
  /** Starts another engine, which speaks the protocol in engine-process.ts. */
  command: string;
  languages: string;
  language: string;
}

export const DEFAULTS: Settings = {
  engine: "sherpa",
  model: "",
  node: "node",
  command: "",
  languages: "en, fr",
  language: "en",
};

export function listLanguages({ languages }: Settings) {
  const codes = languages.split(/[\s,]+/).filter(Boolean);
  return codes.length ? codes : [DEFAULTS.language];
}

export class DictationSettings extends PluginSettingTab {
  constructor(private plugin: DictationPlugin) {
    super(plugin.app, plugin);
  }

  display() {
    const { containerEl, plugin } = this;
    const { settings } = plugin;
    containerEl.empty();

    new Setting(containerEl)
      .setName("Language")
      .setDesc("A model with one language ignores this.")
      .addDropdown((dropdown) => {
        for (const code of listLanguages(settings)) dropdown.addOption(code, languageName(code));
        dropdown.setValue(settings.language).onChange((language) => plugin.save({ language }));
      });
    this.text("Languages to switch between", "Codes such as en and fr, or auto to detect it.", "languages");

    new Setting(containerEl)
      .setName("Engine")
      .setDesc("What turns speech into text.")
      .addDropdown((dropdown) =>
        dropdown
          .addOptions({ sherpa: "sherpa-onnx", command: "Custom command" })
          .setValue(settings.engine)
          .onChange(async (engine) => {
            await plugin.save({ engine: engine === "command" ? "command" : "sherpa" });
            this.display();
          }),
      );
    if (settings.engine === "sherpa") {
      this.text("Model folder", "The full path of any streaming model for sherpa-onnx.", "model");
      this.text("Node.js", "The program that runs the engine.", "node");
    } else this.text("Command", "Starts an engine that speaks the plugin's protocol.", "command");
  }

  /** Saves when the field is left, since a change restarts the engine. */
  private text(name: string, description: string, key: "languages" | "model" | "node" | "command") {
    new Setting(this.containerEl)
      .setName(name)
      .setDesc(description)
      .addText((text) => {
        text.setPlaceholder(DEFAULTS[key]).setValue(this.plugin.settings[key]);
        text.inputEl.addEventListener("change", async () => {
          await this.plugin.save({ [key]: text.getValue().trim() || DEFAULTS[key] });
          if (key === "languages") this.display();
        });
      });
  }
}

export function languageName(code: string) {
  if (code === "auto") return "Detect automatically";
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}
