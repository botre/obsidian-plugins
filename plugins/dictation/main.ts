import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { Prec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { editorInfoField, FileSystemAdapter, Notice, Plugin } from "obsidian";
import { EngineProcess, type Take } from "./engine-process";
import { Hold } from "./hold";
import { openMic } from "./mic";
import { closePreview, openPreview, preview, updatePreview, type Phase } from "./preview";
import { DEFAULTS, DictationSettings, languageName, listLanguages, type Settings } from "./settings";

const HOLD_MS = 300;

interface Session {
  stop(): void;
  cancel(): void;
}

export default class DictationPlugin extends Plugin {
  settings = DEFAULTS;
  private engine = new EngineProcess(() => this.launch());
  private view: EditorView | undefined;
  private session: Session | undefined;
  private hold = new Hold(
    HOLD_MS,
    () => this.begin(),
    () => this.session?.stop(),
  );

  async onload() {
    this.settings = { ...DEFAULTS, ...(await this.loadData()) };
    this.addSettingTab(new DictationSettings(this));
    this.addCommand({
      id: "switch-language",
      name: "Switch language",
      callback: async () => {
        const languages = listLanguages(this.settings);
        const language = languages[(languages.indexOf(this.settings.language) + 1) % languages.length];
        await this.save({ language });
        new Notice(`Dictation: ${languageName(language)}`);
      },
    });

    this.registerEditorExtension([
      preview,
      Prec.highest(EditorView.domEventHandlers({ keydown: (event, view) => this.onKey(event, view) })),
    ]);
    const listen = (win: Window) => {
      this.registerDomEvent(win, "keyup", (event) => event.code === "Space" && this.hold.release(), {
        capture: true,
      });
      // The release goes to another window, so it is never seen here.
      this.registerDomEvent(win, "blur", () => this.hold.release());
    };
    listen(window);
    this.registerEvent(this.app.workspace.on("window-open", (_, win) => listen(win)));
  }

  onunload() {
    this.hold.reset();
    this.session?.cancel();
    this.engine.dispose();
  }

  async save(change: Partial<Settings>) {
    const next = { ...this.settings, ...change };
    const languages = listLanguages(next);
    if (!languages.includes(next.language)) next.language = languages[0];
    const restart = (["engine", "model", "node", "command"] as const).some(
      (key) => next[key] !== this.settings[key],
    );
    this.settings = next;
    if (restart) this.engine.dispose();
    await this.saveData(next);
  }

  /** Returns true to keep the key from the editor. */
  private onKey(event: KeyboardEvent, view: EditorView) {
    const isPlain = !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey;
    if (event.code === "Space" && isPlain && !event.isComposing) {
      if (!event.repeat && (this.session || view.state.readOnly || isVimCommand(view))) return false;
      this.view = view;
      return this.hold.press(event.repeat);
    }
    this.hold.interrupt();
    if (event.key !== "Escape" || !this.session) return false;
    this.session.cancel();
    return true;
  }

  private begin() {
    const { view, settings } = this;
    if (!view) return;
    if (!(settings.engine === "sherpa" ? settings.model : settings.command)) {
      new Notice("Choose a speech model in the Dictation settings first.");
      return;
    }
    this.session = this.record(view);
  }

  private record(view: EditorView): Session {
    const file = view.state.field(editorInfoField, false)?.file;
    let phase: Phase = "opening";
    let isOver = false;
    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    const show = (next: Phase, text: string) => {
      phase = next;
      if (!isOver) updatePreview(view, phase, text);
    };
    openPreview(view);
    const take: Take = this.engine.start(this.settings.language, (text) => show(phase, text));

    const close = (text = "") => {
      if (isOver) return;
      isOver = true;
      this.session = undefined;
      // A tab keeps its editor when it opens another note.
      const isHere =
        view.dom.isConnected &&
        view.state.field(preview, false) &&
        view.state.field(editorInfoField, false)?.file === file;
      closePreview(view, isHere ? text : "");
      if (text && !isHere) new Notice(`The note was closed, so this was not added:\n${text}`, 0);
    };

    const run = async () => {
      // The engine can fail at any point, and that should end the recording too.
      const failed = take.result.then(() => {});
      failed.catch(() => {});
      const mic = await openMic((samples) => take.send(samples));
      try {
        if (!isOver) show("recording", take.text);
        await Promise.race([released, failed]);
      } finally {
        await mic.stop();
      }
      show("finishing", take.text);
      take.stop();
      close(await take.result);
    };
    run().catch((error) => {
      if (isOver) return;
      // What was heard before it failed is still worth keeping.
      const heard = take.text;
      take.cancel();
      close(heard);
      new Notice(`Dictation stopped: ${explain(error)}`);
    });

    return {
      stop: release,
      cancel: () => {
        close();
        take.cancel();
        release();
      },
    };
  }

  private launch() {
    const { engine, model, node, command } = this.settings;
    if (engine === "command") return spawn(command, { shell: true });
    const { adapter } = this.app.vault;
    if (!(adapter instanceof FileSystemAdapter)) throw new Error("This needs the desktop app");
    const script = join(adapter.getFullPath(this.manifest.dir ?? ""), "engine.js");
    return spawn(node, [script, model.replace(/^~(?=\/)/, homedir())]);
  }
}

declare module "@codemirror/view" {
  interface EditorView {
    /** Obsidian's Vim mode keeps its state here. */
    cm?: { state?: { vim?: { insertMode?: boolean } } };
  }
}

/** Outside insert mode, Space moves the cursor in Vim. */
function isVimCommand(view: EditorView) {
  const vim = view.cm?.state?.vim;
  return Boolean(vim && !vim.insertMode);
}

function explain(error: unknown) {
  if (!(error instanceof Error)) return String(error);
  if (error.name === "NotAllowedError") return "Obsidian may not use the microphone.";
  return error.name === "NotFoundError" ? "there is no microphone." : error.message;
}
