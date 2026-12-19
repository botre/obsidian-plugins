import { ItemView, setIcon, type ViewStateResult, type WorkspaceLeaf } from "obsidian";
import { guest, KEYS, PREFIX, readMessage, type State } from "./guest.ts";
import { embedUrl, formatTime, readVideo, watchUrl, type Video } from "./parse.ts";

export const VIEW = "botre-youtube";
export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const STEP = 5;
/** YouTube refuses to play in a page that does not say where it is shown. */
const REFERRER = "https://obsidian.md/";
const MIRROR = "video { transform: scaleX(-1) !important; }";

/** Electron's frame for another site. Obsidian's own web viewer uses it too. */
interface WebView extends HTMLElement {
  executeJavaScript(code: string, userGesture?: boolean): Promise<unknown>;
  insertCSS(css: string): Promise<string>;
  removeInsertedCSS(key: string): Promise<void>;
}

interface Saved {
  video: Video | null;
  flipped: boolean;
}

export class YouTubeView extends ItemView {
  private video: Video | null = null;
  private flipped = false;
  private state: State = { time: 0, rate: 1, paused: true, a: null, b: null, error: null };
  private webview: WebView | null = null;
  /** The mirror style in the current page, so that it can be taken out again. */
  private mirror: string | null = null;
  private ready = false;
  /** Whether the video should start as soon as it loads. Not when Obsidian restores the pane at startup. */
  private autoplay = false;
  private frame!: HTMLElement;
  private bar!: HTMLElement;
  private notice!: HTMLElement;
  private buttons: Record<string, HTMLButtonElement> = {};
  private speed!: HTMLSelectElement;

  constructor(leaf: WorkspaceLeaf) {
    super(leaf);
    this.navigation = false;
  }

  getViewType() {
    return VIEW;
  }

  getDisplayText() {
    return "YouTube";
  }

  getIcon() {
    return "youtube";
  }

  async onOpen() {
    const root = this.contentEl;
    root.empty();
    root.addClass("botre-youtube");
    root.tabIndex = -1;
    // The controls go on top, since Obsidian's status bar covers the bottom corner.
    this.bar = root.createDiv("botre-youtube-bar");
    this.notice = root.createDiv("botre-youtube-notice");
    this.frame = root.createDiv("botre-youtube-frame");
    this.renderBar();
    this.registerDomEvent(root, "keydown", (event) => this.onKey(event));
    this.loadVideo();
  }

  async onClose() {
    this.webview?.remove();
    this.webview = null;
  }

  getState(): Record<string, unknown> {
    const saved: Saved = { video: this.video, flipped: this.flipped };
    return { ...saved };
  }

  async setState(state: unknown, result: ViewStateResult) {
    const saved = typeof state === "object" && state !== null ? state : {};
    const flipped: unknown = Reflect.get(saved, "flipped");
    if (typeof flipped === "boolean") this.flipped = flipped;
    // Obsidian may hand back the state this pane gave it, and that video is already loaded.
    const raw: unknown = Reflect.get(saved, "video");
    const video = raw === this.video ? null : readVideo(raw);
    if (video) {
      this.video = video;
      this.autoplay = Reflect.get(saved, "play") === true;
      this.loadVideo();
    }
    this.renderBar();
    await super.setState(state, result);
  }

  private loadVideo() {
    if (!this.frame) return;
    this.state = { time: this.video?.start ?? 0, rate: 1, paused: true, a: null, b: null, error: null };
    this.ready = false;
    this.mirror = null;
    this.webview?.remove();
    this.webview = null;
    this.frame.empty();
    this.showError();
    if (!this.video) {
      this.frame.createDiv({
        cls: "botre-youtube-empty",
        text: "Click a YouTube link in a note to watch it here.",
      });
      this.renderBar();
      return;
    }
    // A new frame for each video, since one that is still loading the last video would mix up their events.
    const webview = createEl("webview" as "div") as unknown as WebView;
    webview.setAttribute("httpreferrer", REFERRER);
    webview.setAttribute("src", embedUrl(this.video));
    webview.addClass("botre-youtube-player");
    webview.addEventListener("dom-ready", () => void this.onPage(webview));
    webview.addEventListener("console-message", (event) => {
      const { message } = event as Event & { message?: string };
      if (webview === this.webview && message?.startsWith(PREFIX))
        this.onMessage(message.slice(PREFIX.length));
    });
    this.frame.appendChild(webview);
    this.webview = webview;
    this.renderBar();
  }

  /** Each page in the player gets the remote control, the mirror if it is on, and a press of play. */
  private async onPage(webview: WebView) {
    if (webview !== this.webview) return;
    await webview.executeJavaScript(
      `(${guest.toString()})(${JSON.stringify(PREFIX)}, ${JSON.stringify(KEYS)})`,
    );
    this.mirror = this.flipped ? await webview.insertCSS(MIRROR) : null;
    this.ready = true;
    // The player only starts by itself after a click inside it. Asking it to, as if clicked, works too.
    for (let i = 0; this.autoplay && i < 20 && webview === this.webview; i++) {
      const started = await this.run<boolean>(
        `(() => { const p = document.getElementById("movie_player"); if (!p || !p.playVideo) return false; p.playVideo(); return true; })()`,
      );
      if (started) break;
      await sleep(250);
    }
    this.renderBar();
  }

  private onMessage(text: string) {
    const message = readMessage(text);
    if (!message) return;
    if (message.kind === "state") this.setPlayerState(message.state);
    else if (message.key === "h") void this.toggleFlip();
  }

  private setPlayerState(state: State) {
    const changed = JSON.stringify({ ...state, time: 0 }) !== JSON.stringify({ ...this.state, time: 0 });
    this.state = state;
    if (changed) {
      this.showError();
      this.renderBar();
    }
  }

  private async run<T>(code: string): Promise<T | null> {
    const webview = this.webview;
    if (!webview) return null;
    try {
      return (await webview.executeJavaScript(code, true)) as T;
    } catch {
      return null;
    }
  }

  private async call(method: string, ...args: unknown[]) {
    if (!this.ready) return;
    const state = await this.run<State>(
      `(() => { botreYoutube.${method}(${args.map((a) => JSON.stringify(a)).join(", ")}); return botreYoutube.state(); })()`,
    );
    if (state) this.setPlayerState(state);
  }

  private async toggleFlip() {
    this.flipped = !this.flipped;
    const webview = this.webview;
    if (webview && this.ready) {
      if (this.flipped && !this.mirror) this.mirror = await webview.insertCSS(MIRROR);
      else if (!this.flipped && this.mirror) {
        await webview.removeInsertedCSS(this.mirror);
        this.mirror = null;
      }
    }
    this.renderBar();
    this.app.workspace.requestSaveLayout();
  }

  private stepSpeed(by: number) {
    const at = SPEEDS.indexOf(closest(this.state.rate));
    const next = SPEEDS[Math.min(SPEEDS.length - 1, Math.max(0, at + by))];
    void this.call("setRate", next);
  }

  private onKey(event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target instanceof HTMLSelectElement) return;
    const actions: Record<string, () => unknown> = {
      ArrowLeft: () => this.call("seek", -STEP),
      ArrowRight: () => this.call("seek", STEP),
      " ": () => this.call("toggle"),
      k: () => this.call("toggle"),
      "<": () => this.stepSpeed(-1),
      ">": () => this.stepSpeed(1),
      h: () => this.toggleFlip(),
      a: () => this.call("setA"),
      b: () => this.call("setB"),
      x: () => this.call("clearLoop"),
    };
    const action = actions[event.key];
    if (!action) return;
    event.preventDefault();
    void action();
  }

  private renderBar() {
    if (!this.bar) return;
    const { a, b, rate } = this.state;
    const disabled = !this.video;
    if (!this.bar.hasChildNodes()) {
      this.buttons.back = this.button("rotate-ccw", `Back ${STEP} seconds (←)`, () =>
        this.call("seek", -STEP),
      );
      this.buttons.forward = this.button("rotate-cw", `Forward ${STEP} seconds (→)`, () =>
        this.call("seek", STEP),
      );
      this.speed = this.bar.createEl("select", {
        cls: "dropdown botre-youtube-speed",
        attr: { "aria-label": "Speed (< and >)" },
      });
      for (const speed of SPEEDS) this.speed.createEl("option", { text: `${speed}×`, value: String(speed) });
      this.speed.addEventListener("change", () => void this.call("setRate", Number(this.speed.value)));
      this.buttons.flip = this.button("flip-horizontal-2", "Flip (H)", () => this.toggleFlip(), "Flip");
      this.bar.createDiv("botre-youtube-space");
      const loop = this.bar.createSpan({ cls: "botre-youtube-loop", attr: { "aria-label": "A-B loop" } });
      setIcon(loop, "repeat");
      loop.createSpan({ text: "Loop" });
      this.buttons.a = this.button("", "Loop from here (A)", () => this.call("setA"), "A");
      this.buttons.b = this.button("", "Loop up to here (B)", () => this.call("setB"), "B");
      this.buttons.a.addClass("botre-youtube-mark");
      this.buttons.b.addClass("botre-youtube-mark");
      this.buttons.clear = this.button("x", "Stop looping (X)", () => this.call("clearLoop"));
      this.bar.createDiv("botre-youtube-space");
      this.buttons.browser = this.button("external-link", "Open in browser", () => this.openInBrowser());
    }
    for (const el of Object.values(this.buttons)) el.disabled = disabled;
    this.speed.disabled = disabled;
    this.speed.value = String(closest(rate));
    this.buttons.flip.toggleClass("is-active", this.flipped);
    this.buttons.flip.setAttr("aria-pressed", String(this.flipped));
    this.buttons.a.setText(a === null ? "A" : `A ${formatTime(a)}`);
    this.buttons.b.setText(b === null ? "B" : `B ${formatTime(b)}`);
    this.buttons.a.toggleClass("is-active", a !== null);
    this.buttons.b.toggleClass("is-active", b !== null);
    // Hidden rather than removed, so the bar keeps its layout.
    this.buttons.clear.toggleClass("is-hidden", a === null && b === null);
  }

  private button(icon: string, label: string, run: () => unknown, text = "") {
    const el = this.bar.createEl("button", { cls: "botre-youtube-button", attr: { "aria-label": label } });
    if (icon) setIcon(el, icon);
    if (text) el.createSpan({ text });
    el.addEventListener("click", (event) => {
      // After a mouse click, keep the shortcuts working instead of leaving focus on the button.
      if (event.detail) this.contentEl.focus({ preventScroll: true });
      void run();
    });
    return el;
  }

  private showError() {
    const { error } = this.state;
    this.notice.empty();
    this.notice.toggle(!!error);
    if (!error) return;
    this.notice.createSpan({ text: `${error} ` });
    const link = this.notice.createEl("a", { text: "Watch it in the browser instead.", href: "#" });
    link.addEventListener("click", (event) => {
      event.preventDefault();
      void this.openInBrowser();
    });
  }

  /** Asks the player for the time only now, so that nothing runs while the video just plays. */
  private async openInBrowser() {
    if (!this.video) return;
    const state = this.ready ? await this.run<State>("botreYoutube.state()") : null;
    window.open(watchUrl(this.video, state?.time ?? this.video.start));
  }
}

const closest = (rate: number) =>
  SPEEDS.reduce((best, speed) => (Math.abs(speed - rate) < Math.abs(best - rate) ? speed : best));

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
