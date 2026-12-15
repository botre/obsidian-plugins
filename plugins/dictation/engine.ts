import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { OnlineStream } from "sherpa-onnx-node";
import type { Reply, Request } from "./engine-process";
import { describeModel } from "./model";

// Runs in its own process: node engine.js <model folder>
const RATE = 16000;
const folder = process.argv[2];

const reply = (message: Reply) => process.stdout.write(JSON.stringify(message) + "\n");

async function main() {
  if (!existsSync(folder)) throw new Error(`There is no folder ${folder}`);
  const overrides = join(folder, "dictation.json");
  const config = describeModel(
    folder,
    readdirSync(folder),
    existsSync(overrides) ? JSON.parse(readFileSync(overrides, "utf8")) : {},
  );
  const { OnlineRecognizer } = await import("sherpa-onnx-node");
  const recognizer = new OnlineRecognizer(config);
  let take: { id: number; stream: OnlineStream; text: string } | undefined;

  const decode = (stream: OnlineStream) => {
    while (recognizer.isReady(stream)) recognizer.decode(stream);
    return recognizer.getResult(stream).text.trim().replace(/\s+/g, " ");
  };

  const handle = (request: Request) => {
    const { id } = request;
    if (request.type === "start") {
      take = { id, stream: recognizer.createStream(), text: "" };
      // Models with one language ignore this.
      take.stream.setOption("language", request.language);
    }
    if (take?.id !== id) return;
    const { stream } = take;
    if (request.type === "audio") {
      stream.acceptWaveform({ sampleRate: RATE, samples: toFloats(request.data) });
      const text = decode(stream);
      if (text !== take.text) reply({ type: "partial", id, text: (take.text = text) });
    } else if (request.type === "stop") {
      // The last word only comes out once something follows it.
      stream.acceptWaveform({ sampleRate: RATE, samples: new Float32Array(RATE * 0.4) });
      stream.inputFinished();
      reply({ type: "final", id, text: decode(stream) });
      take = undefined;
    } else if (request.type === "cancel") take = undefined;
  };

  for await (const line of createInterface({ input: process.stdin })) handle(JSON.parse(line));
}

function toFloats(data: string) {
  const bytes = Buffer.from(data, "base64");
  return Float32Array.from({ length: bytes.length >> 1 }, (_, i) => bytes.readInt16LE(i * 2) / 32768);
}

main().catch((error) => {
  reply({ type: "error", message: error instanceof Error ? error.message : String(error) });
  process.exitCode = 1;
});
