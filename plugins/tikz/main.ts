import { Plugin } from "obsidian";
import { registerBlock } from "../../shared/block";
import { explain, type Explanation } from "./explain";

const ASSETS = ["core.dump.gz", "tex.wasm.gz", "tex_files.tar.gz"];
const TIMEOUT = 30_000;

/** TeX read the diagram and rejected it, as opposed to the plugin failing. */
class TexError extends Error {
  constructor(public log: string) {
    super("TikZ could not compile this diagram");
  }
}

interface Job {
  resolve(html: string): void;
  reject(error: Error): void;
}

export default class TikzPlugin extends Plugin {
  private worker: Promise<Worker> | undefined;
  private jobs = new Map<number, Job>();
  private fonts = new Map<string, Promise<void>>();
  private nextId = 0;

  onload() {
    registerBlock(this, "tikz", (source, el) => this.render(source, el));
    this.register(() => this.stop(new Error("TikZ was turned off")));
  }

  private path = (name: string) => `${this.manifest.dir}/${name}`;

  private async render(source: string, el: HTMLElement) {
    const kept = source
      .replaceAll("&nbsp;", "")
      .split("\n")
      .map((text, i) => ({ text: text.trim(), line: i + 1 }))
      .filter(({ text }) => text);
    const tex = kept.map(({ text }) => text).join("\n");
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(tex));
    const hash = [...new Uint8Array(digest)]
      .slice(0, 12)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    const cached = this.path(`cache/${hash}.svg`);
    const { adapter } = this.app.vault;
    let svg: string;
    if (await adapter.exists(cached)) svg = await adapter.read(cached);
    else {
      const skeleton = el.createDiv({ cls: "botre-tikz-loading" });
      try {
        svg = clean(await this.compile(tex), hash);
      } catch (error) {
        if (!(error instanceof TexError)) throw error;
        showError(
          el,
          source,
          explain(
            source,
            error.log,
            kept.map(({ line }) => line),
          ),
        );
        return;
      } finally {
        skeleton.remove();
      }
      if (!(await adapter.exists(this.path("cache")))) await adapter.mkdir(this.path("cache"));
      await adapter.write(cached, svg);
    }
    await Promise.all(
      [...new Set([...svg.matchAll(/font-family="([a-z0-9]+)"/g)].map((m) => m[1]))].map((name) =>
        this.loadFont(name),
      ),
    );
    const box = el.createDiv({ cls: "botre-tikz" });
    box.append(...new DOMParser().parseFromString(svg, "text/html").body.childNodes);
  }

  private loadFont(name: string) {
    let font = this.fonts.get(name);
    if (!font) {
      font = this.app.vault.adapter
        .readBinary(this.path(`fonts/${name}.ttf`))
        .then((data) => new FontFace(name, data).load())
        .then((face) => void document.fonts.add(face))
        .catch(() => undefined);
      this.fonts.set(name, font);
    }
    return font;
  }

  private async start() {
    const { adapter } = this.app.vault;
    const [code, ...assets] = await Promise.all([
      adapter.read(this.path("engine.js")),
      ...ASSETS.map((name) => adapter.readBinary(this.path(`tex/${name}`))),
    ]);
    const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
    const worker = new Worker(url);
    URL.revokeObjectURL(url);
    worker.onmessage = ({ data }) => {
      const job = this.jobs.get(data.id);
      this.jobs.delete(data.id);
      if (data.error) job?.reject(data.log === undefined ? new Error(data.error) : new TexError(data.log));
      else job?.resolve(data.html);
    };
    worker.onerror = () => this.stop(new Error("TikZ stopped unexpectedly"));
    worker.postMessage({ assets }, assets);
    return worker;
  }

  private stop(error: Error) {
    void this.worker?.then((worker) => worker.terminate()).catch(() => undefined);
    this.worker = undefined;
    this.jobs.forEach((job) => job.reject(error));
    this.jobs.clear();
  }

  private async compile(source: string) {
    const worker = await (this.worker ??= this.start());
    const id = this.nextId++;
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(
        () => this.stop(new Error("TikZ took too long to compile this diagram")),
        TIMEOUT,
      );
      const done =
        <T>(then: (value: T) => void) =>
        (value: T) => {
          clearTimeout(timer);
          then(value);
        };
      this.jobs.set(id, { resolve: done(resolve), reject: done(reject) });
      worker.postMessage({ id, source });
    });
  }
}

function showError(el: HTMLElement, source: string, { what, hint, line, column, raw }: Explanation) {
  const card = el.createDiv({ cls: "botre-tikz-error" });
  card.createDiv({ cls: "botre-tikz-error-title", text: line ? `Line ${line}: ${what}` : what });
  if (hint) card.createDiv({ text: hint });
  if (line) {
    const text = source.split("\n")[line - 1].replace(/\t/g, " ");
    const pointer = column === undefined ? "" : `\n${" ".repeat(column)}^`;
    card.createEl("pre", { text: text + pointer });
  }
  if (raw && raw !== hint) {
    const details = card.createEl("details");
    details.createEl("summary", { text: "What TeX said" });
    details.createDiv({ text: raw });
  }
}

function clean(html: string, hash: string) {
  // TeX reuses the same ids in every diagram, and its soft hyphens hide some symbols.
  const unique = html.replaceAll("&#173;", "&#172;").replace(/(id="|#)pgf/g, `$1pgf${hash}`);
  const svg = new DOMParser().parseFromString(unique, "text/html").querySelector("svg");
  if (!svg) throw new Error("TikZ could not compile this diagram");
  svg.querySelectorAll("script, foreignObject").forEach((el) => el.remove());
  for (const el of [svg, ...svg.querySelectorAll("*")])
    for (const { name, value } of [...el.attributes]) {
      if (name.startsWith("on")) el.removeAttribute(name);
      else if (/^(#000(000)?|black)$/.test(value)) el.setAttribute(name, "currentColor");
    }
  return svg.outerHTML;
}
