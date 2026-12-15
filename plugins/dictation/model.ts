/** Options for sherpa-onnx, as in its `OnlineRecognizerConfig`. */
export interface Config {
  featConfig?: Record<string, unknown>;
  modelConfig?: Record<string, unknown>;
  [option: string]: unknown;
}

/**
 * Works out how to load a streaming model from the files in its folder. `overrides` is the content of an
 * optional `dictation.json` next to them, for a model that is guessed wrong.
 */
export function describeModel(folder: string, files: string[], overrides: Config = {}): Config {
  const path = (file: string) => `${folder}/${file}`;
  const find = (part: string) => {
    const found = files.filter((file) => file.endsWith(".onnx") && file.includes(part)).sort();
    // The int8 files are smaller and faster.
    const file = found.find((name) => name.includes("int8")) ?? found[0];
    return file && path(file);
  };
  const [encoder, decoder, joiner, model] = ["encoder", "decoder", "joiner", "model"].map(find);
  const network =
    encoder && decoder && joiner
      ? { transducer: { encoder, decoder, joiner } }
      : encoder && decoder
        ? { paraformer: { encoder, decoder } }
        : model
          ? { [ctcFamily(folder)]: { model } }
          : {};
  if (!Object.keys(network).length && !overrides.modelConfig)
    throw new Error(`There is no streaming speech model in ${folder}`);
  return {
    ...overrides,
    // NeMo transducers replace the feature size with their own.
    featConfig: { sampleRate: 16000, featureDim: 80, ...overrides.featConfig },
    modelConfig: {
      ...network,
      tokens: path("tokens.txt"),
      // More threads are barely faster, and keep far more of the processor busy.
      numThreads: 2,
      provider: "cpu",
      debug: 0,
      ...overrides.modelConfig,
    },
  };
}

/** These look the same on disk, so only the name tells them apart. */
function ctcFamily(folder: string) {
  const name = folder.split(/[\\/]/).at(-1) ?? "";
  if (/nemo/i.test(name)) return "nemoCtc";
  return /t-one/i.test(name) ? "toneCtc" : "zipformer2Ctc";
}
