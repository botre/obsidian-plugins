// Runs in a worker: TeX takes about a second, which would freeze the editor.
import * as library from "node-tikzjax/dist/library";
import { dvi2html } from "@prinsss/dvi2html";
import { Buffer } from "buffer/";

let core: Uint8Array;
let wasm: WebAssembly.Module;
let files: Map<string, Uint8Array>;

const gunzip = async (data: ArrayBuffer) =>
  new Uint8Array(
    await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer(),
  );

function untar(tar: Uint8Array) {
  const out = new Map<string, Uint8Array>();
  const text = (from: number, length: number) =>
    new TextDecoder().decode(tar.subarray(from, from + length)).replace(/\0.*$/s, "");
  for (let at = 0; at + 512 <= tar.length && tar[at];) {
    const size = parseInt(text(at + 124, 12), 8) || 0;
    out.set(text(at, 100).replace(/^\.\//, ""), tar.slice(at + 512, at + 512 + size));
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return out;
}

async function compile(source: string) {
  const log: string[] = [];
  console.log = (...parts) => log.push(parts.join(" "));
  library.setShowConsole();
  library.writeFileSync("input.tex", Buffer.from(source));
  const memory = new WebAssembly.Memory({ initial: library.pages, maximum: library.pages });
  new Uint8Array(memory.buffer).set(core);
  library.setMemory(memory.buffer);
  library.setInput(" input.tex \n\\end\n", undefined);
  library.setFileLoader(async (path: string) => {
    const file = files.get(path.replace("/tex_files/", ""));
    if (!file) throw new Error("Missing file");
    return file;
  });
  try {
    const instance = await WebAssembly.instantiate(wasm, { library: library, env: { memory } });
    await library.executeAsync(instance.exports);
    const dvi = library.readFileSync("input.dvi");
    let html = "";
    async function* stream() {
      yield Buffer.from(dvi);
    }
    await dvi2html(stream(), { write: (chunk: unknown) => (html += String(chunk)) });
    if (!html.includes("<svg")) throw new Error();
    return html;
  } catch {
    throw Object.assign(new Error("TikZ could not compile this diagram"), { log: log.join("\n") });
  } finally {
    library.deleteEverything();
  }
}

let queue: Promise<void> = Promise.resolve();
type RequestData = { assets: [ArrayBuffer, ArrayBuffer, ArrayBuffer] } | { id: number; source: string };
self.onmessage = ({ data }: MessageEvent<RequestData>) => {
  queue = queue.then(async () => {
    try {
      if ("assets" in data) {
        const [dump, code, tar] = await Promise.all(data.assets.map(gunzip));
        core = dump;
        wasm = await WebAssembly.compile(code);
        files = untar(tar);
      } else self.postMessage({ id: data.id, html: await compile(data.source) });
    } catch (error) {
      const log = error instanceof Error && "log" in error ? error.log : undefined;
      self.postMessage({
        id: "id" in data ? data.id : undefined,
        error: error instanceof Error ? error.message : String(error),
        log,
      });
    }
  });
};
