import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";

/**
 * The protocol between the plugin and a speech engine: one JSON object per line. Audio is 16 kHz mono,
 * as base64 of signed 16-bit little-endian samples. An engine answers with the `id` of the request, and
 * every `text` holds the whole transcript so far. It exits when its input closes.
 */
export type Request =
  | { type: "start"; id: number; language: string }
  | { type: "audio"; id: number; data: string }
  | { type: "stop"; id: number }
  | { type: "cancel"; id: number };

export type Reply =
  | { type: "partial"; id: number; text: string }
  | { type: "final"; id: number; text: string }
  | { type: "error"; id?: number; message: string };

/** One dictation. */
export interface Take {
  /** The latest transcript. */
  readonly text: string;
  /** Resolves with the final transcript, and rejects when the engine fails. */
  readonly result: Promise<string>;
  send(samples: Int16Array): void;
  stop(): void;
  cancel(): void;
}

interface Active {
  id: number;
  text: string;
  onText: (text: string) => void;
  resolve: (text: string) => void;
  reject: (error: Error) => void;
}

const IDLE_MS = 10 * 60_000;
const SILENCE_MS = 30_000;

/** Runs a speech engine in its own process. It starts on first use and quits after ten idle minutes. */
export class EngineProcess {
  private child: ChildProcessWithoutNullStreams | undefined;
  private active: Active | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private lastId = 0;

  private isStopping = false;
  private launch: () => ChildProcessWithoutNullStreams;
  private idle: number;
  private silence: number;

  constructor(launch: () => ChildProcessWithoutNullStreams, idle = IDLE_MS, silence = SILENCE_MS) {
    this.launch = launch;
    this.idle = idle;
    this.silence = silence;
  }

  start(language: string, onText: (text: string) => void): Take {
    if (this.active) throw new Error("The last dictation is not finished yet");
    clearTimeout(this.timer);
    const id = ++this.lastId;
    const { promise: result, resolve, reject } = withResolvers<string>();
    const active: Active = { id, text: "", onText, resolve, reject };
    this.active = active;
    const send = (request: Request) => {
      if (this.active === active) this.child?.stdin.write(JSON.stringify(request) + "\n");
    };
    try {
      this.child ??= this.open();
      send({ type: "start", id, language });
    } catch (error) {
      this.dispose(error instanceof Error ? error : new Error(String(error)));
    }
    return {
      get text() {
        return active.text;
      },
      result,
      send: (samples) => {
        const bytes = Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength);
        send({ type: "audio", id, data: bytes.toString("base64") });
      },
      stop: () => {
        send({ type: "stop", id });
        if (this.active === active) this.watch();
      },
      cancel: () => {
        send({ type: "cancel", id });
        if (this.active === active) this.settle();
        resolve("");
      },
    };
  }

  /** Ends the process, and any dictation with it. The next one starts a fresh process. */
  dispose(reason = new Error("The speech engine was closed")) {
    const { child, active } = this;
    this.child = this.active = undefined;
    this.isStopping = false;
    clearTimeout(this.timer);
    child?.stdin.end();
    child?.kill();
    active?.reject(reason);
  }

  private open() {
    const child = this.launch();
    let complaint = "";
    const gone = (reason: string) => {
      if (this.child === child) this.dispose(new Error(complaint.trim().split("\n").at(-1) || reason));
    };
    child.stderr.on("data", (data) => (complaint = (complaint + data).slice(-2000)));
    child.stdin.on("error", () => {});
    child.on("error", (error) => gone(error.message));
    child.on("close", (code) => gone(`The speech engine quit with code ${code}`));
    createInterface({ input: child.stdout }).on("line", (line) => {
      if (this.child === child) this.receive(line);
    });
    return child;
  }

  private receive(line: string) {
    const reply = parseReply(line);
    const { active } = this;
    if (!reply) return;
    if (reply.type === "error") {
      if (reply.id === undefined || reply.id === active?.id) this.dispose(new Error(reply.message));
      return;
    }
    if (!active || reply.id !== active.id) return;
    active.text = reply.text;
    if (reply.type === "final") {
      this.settle();
      active.resolve(reply.text);
    } else {
      if (this.isStopping) this.watch();
      active.onText(reply.text);
    }
  }

  /** Gives up on an engine that stays silent after it was asked to finish. */
  private watch() {
    this.isStopping = true;
    clearTimeout(this.timer);
    this.timer = setTimeout(
      () => this.dispose(new Error("The speech engine stopped responding")),
      this.silence,
    );
  }

  private settle() {
    this.active = undefined;
    this.isStopping = false;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.dispose(), this.idle);
  }
}

/** Ignores anything else an engine prints. */
function parseReply(line: string): Reply | null {
  try {
    const reply = JSON.parse(line);
    if (reply?.type === "error") return { ...reply, message: String(reply.message) };
    const isText = reply?.type === "partial" || reply?.type === "final";
    return isText && typeof reply.text === "string" ? reply : null;
  } catch {
    return null;
  }
}

function withResolvers<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => ([resolve, reject] = [yes, no]));
  return { promise, resolve, reject };
}
