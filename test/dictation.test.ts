import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { describe, test } from "node:test";
import { history, undo } from "@codemirror/commands";
import { EditorState, Transaction, type TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { EngineProcess } from "../plugins/dictation/engine-process.ts";
import { Hold } from "../plugins/dictation/hold.ts";
import { describeModel } from "../plugins/dictation/model.ts";
import { closePreview, openPreview, preview, updatePreview } from "../plugins/dictation/preview.ts";

describe("Dictation", () => {
  test("a tap types, and a hold records", (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const log: string[] = [];
    const hold = new Hold(
      300,
      () => log.push("begin"),
      () => log.push("end"),
    );
    assert.equal(hold.press(false), false);
    t.mock.timers.tick(200);
    hold.release();
    t.mock.timers.tick(500);
    assert.deepEqual(log, []);

    hold.press(false);
    assert.equal(hold.press(true), true);
    t.mock.timers.tick(300);
    assert.equal(hold.press(true), true);
    hold.release();
    hold.release();
    assert.deepEqual(log, ["begin", "end"]);

    // Fast typing presses the next key before Space is released.
    hold.press(false);
    hold.interrupt();
    t.mock.timers.tick(500);
    hold.release();
    assert.deepEqual(log, ["begin", "end"]);
  });

  function edit(doc: string, head = doc.length) {
    const view = {
      state: EditorState.create({ doc, selection: { anchor: head }, extensions: [history(), preview] }),
      dispatch: (spec: TransactionSpec | Transaction) => {
        view.state = (spec instanceof Transaction ? spec : view.state.update(spec)).state;
      },
    };
    const type = (insert: string) => {
      const { head } = view.state.selection.main;
      view.dispatch({
        changes: { from: head, insert },
        selection: { anchor: head + insert.length },
        userEvent: "input.type",
      });
    };
    return { view: view as unknown as EditorView, type, doc: () => view.state.doc.toString() };
  }

  test("the preview stays out of the note until it is done", () => {
    const { view, type, doc } = edit("Say");
    type(" ");
    openPreview(view);
    assert.equal(doc(), "Say");
    updatePreview(view, "recording", "hello wor");
    assert.equal(doc(), "Say");
    assert.equal(view.state.field(preview)?.text, " hello wor");
    closePreview(view, "hello world.");
    assert.equal(doc(), "Say hello world.");
    assert.equal(view.state.selection.main.head, doc().length);
    assert.equal(view.state.field(preview), null);
    type("!");
    undo(view);
    assert.equal(doc(), "Say hello world.");
    undo(view);
    assert.equal(doc(), "Say");
  });

  test("dictated text is spaced from its neighbors", () => {
    const dictate = (before: string, after: string) => {
      const { view, type, doc } = edit(before + after, before.length);
      type(" ");
      openPreview(view);
      closePreview(view, "one two");
      return doc();
    };
    assert.equal(dictate("", ""), "one two");
    assert.equal(dictate("a ", "b"), "a one two b");
    assert.equal(dictate("a", ", b"), "a one two, b");
    assert.equal(dictate("(", ")"), "(one two)");
    assert.equal(dictate("a\n", "\nb"), "a\none two\nb");
  });

  test("a cancelled dictation leaves nothing", () => {
    const { view, type, doc } = edit("Say");
    type(" ");
    openPreview(view);
    updatePreview(view, "recording", "never mind");
    closePreview(view);
    assert.equal(doc(), "Say");
  });

  test("the kind of model comes from its files", () => {
    const kind = (folder: string, ...files: string[]) => describeModel(folder, files).modelConfig;
    const nemotron = kind("/m/nemotron", "encoder.int8.onnx", "decoder.int8.onnx", "joiner.int8.onnx");
    assert.deepEqual(nemotron?.transducer, {
      encoder: "/m/nemotron/encoder.int8.onnx",
      decoder: "/m/nemotron/decoder.int8.onnx",
      joiner: "/m/nemotron/joiner.int8.onnx",
    });
    const zipformer = kind(
      "/m/z",
      "encoder-99.int8.onnx",
      "encoder-99.onnx",
      "decoder-99.onnx",
      "joiner-99.onnx",
    );
    assert.deepEqual(zipformer?.transducer, {
      encoder: "/m/z/encoder-99.int8.onnx",
      decoder: "/m/z/decoder-99.onnx",
      joiner: "/m/z/joiner-99.onnx",
    });
    assert.ok(kind("/m/p", "encoder.onnx", "decoder.onnx")?.paraformer);
    assert.ok(kind("/m/streaming-nemo-ctc", "model.onnx")?.nemoCtc);
    assert.ok(kind("/m/zipformer-ctc", "model.int8.onnx")?.zipformer2Ctc);
    assert.throws(() => describeModel("/m/empty", ["README.md"]), /no streaming speech model/);

    const tuned = describeModel("/m/x", ["model.onnx"], {
      featConfig: { featureDim: 128 },
      modelConfig: { numThreads: 8 },
      blankPenalty: 1,
    });
    assert.deepEqual(tuned.featConfig, { sampleRate: 16000, featureDim: 128 });
    assert.equal(tuned.modelConfig?.numThreads, 8);
    assert.equal(tuned.blankPenalty, 1);
  });

  /** Counts the samples it was sent, and prints noise in between like real engines do. */
  const FAKE = `
let count = 0, language;
const say = (reply) => console.log(JSON.stringify(reply));
require("readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const { type, id, data, ...rest } = JSON.parse(line);
  if (type === "start") { count = 0; language = rest.language; console.log("loading"); }
  if (type === "audio") { count += Buffer.from(data, "base64").length / 2; say({ type: "partial", id, text: count + "" }); }
  if (type === "stop" && language === "hang") return;
  if (type === "stop" && language === "crash") { console.error("out of memory"); process.exit(3); }
  if (type === "stop") say({ type: "final", id, text: language + " " + count });
});`;

  test("any program can be the engine", async (t) => {
    let launches = 0;
    const engine = new EngineProcess(() => (launches++, spawn(process.execPath, ["-e", FAKE])), 60_000, 300);
    t.after(() => engine.dispose());
    const seen: string[] = [];
    const dictate = (language: string) => {
      const take = engine.start(language, (text) => seen.push(text));
      take.send(new Int16Array(1280));
      take.send(new Int16Array(20));
      take.stop();
      return take;
    };
    assert.equal(await dictate("fr").result, "fr 1300");
    assert.deepEqual(seen, ["1280", "1300"]);

    // The answer to a cancelled take does not end up in the next one.
    const cancelled = engine.start("en", () => assert.fail());
    cancelled.send(new Int16Array(5));
    cancelled.cancel();
    assert.equal(await cancelled.result, "");
    assert.equal(await dictate("en").result, "en 1300");
    assert.equal(launches, 1);

    const crashed = dictate("crash");
    await assert.rejects(crashed.result, /out of memory/);
    assert.equal(crashed.text, "1300");
    await assert.rejects(dictate("hang").result, /stopped responding/);
    assert.equal(await dictate("en").result, "en 1300");
    assert.equal(launches, 3);
  });

  test("a missing engine is reported", async () => {
    const engine = new EngineProcess(() => spawn("/does/not/exist"));
    await assert.rejects(engine.start("en", () => {}).result, /ENOENT/);
  });
});
