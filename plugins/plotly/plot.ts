import type { Spec } from "./chart";

type Values = Record<string, number>;
type Formula = (values: Values) => number;

const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  exp: Math.exp,
  ln: Math.log,
  log: Math.log10,
  log2: Math.log2,
  sqrt: Math.sqrt,
  abs: Math.abs,
  sign: Math.sign,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
  min: Math.min,
  max: Math.max,
};
const CONSTANTS: Values = { pi: Math.PI, e: Math.E };

/** Reads a formula such as `2x^2 + sin(a*x)` without running it as code. */
export function compile(source: string): { formula: Formula; names: Set<string> } {
  const tokens = source.match(/\d+\.?\d*|\.\d+|[a-z]\w*|[-+*/^(),]/gi) ?? [];
  if (tokens.join("") !== source.replace(/\s/g, "")) throw new Error(`Cannot read "${source}"`);
  const names = new Set<string>();
  let at = 0;
  const expect = (token: string) => {
    if (tokens[at++] !== token) throw new Error(`"${source}" is missing a ${token}`);
  };

  function sum(): Formula {
    let result = product();
    while (tokens[at] === "+" || tokens[at] === "-") {
      const sign = tokens[at++] === "+" ? 1 : -1;
      const left = result;
      const right = product();
      result = (v) => left(v) + sign * right(v);
    }
    return result;
  }
  function product(): Formula {
    let result = signed();
    while (/^[*/(\w.]/.test(tokens[at] ?? "")) {
      const divide = tokens[at] === "/";
      if (tokens[at] === "*" || divide) at++;
      const left = result;
      const right = signed();
      result = divide ? (v) => left(v) / right(v) : (v) => left(v) * right(v);
    }
    return result;
  }
  function signed(): Formula {
    if (tokens[at] !== "-") return power();
    at++;
    const value = signed();
    return (v) => -value(v);
  }
  function power(): Formula {
    const base = atom();
    if (tokens[at] !== "^") return base;
    at++;
    const exponent = signed();
    return (v) => base(v) ** exponent(v);
  }
  function atom(): Formula {
    const token = tokens[at++];
    if (token === undefined) throw new Error(`"${source}" is not finished`);
    if (/^[\d.]/.test(token)) return () => Number(token);
    if (token === "(") {
      const inner = sum();
      expect(")");
      return inner;
    }
    if (!/^[a-z]/i.test(token)) throw new Error(`Did not expect "${token}" in "${source}"`);
    if (Object.hasOwn(FUNCTIONS, token)) {
      expect("(");
      const args = [sum()];
      while (tokens[at] === ",") {
        at++;
        args.push(sum());
      }
      expect(")");
      return (v) => FUNCTIONS[token](...args.map((arg) => arg(v)));
    }
    if (Object.hasOwn(CONSTANTS, token)) return () => CONSTANTS[token];
    names.add(token);
    return (v) => v[token];
  }

  const formula = sum();
  if (at < tokens.length) throw new Error(`Did not expect "${tokens[at]}" in "${source}"`);
  return { formula, names };
}

export interface Knob {
  name: string;
  min: number;
  max: number;
}

export interface Plot {
  title?: string;
  x: [number, number];
  y?: [number, number];
  curves: { label: string; formula: Formula }[];
  knobs: Knob[];
  /** Starting values of the knobs and constants. */
  values: Values;
}

function number(source: string) {
  const { formula, names } = compile(source);
  const value = formula({});
  if (names.size || !Number.isFinite(value)) throw new Error(`"${source.trim()}" is not a number`);
  return value;
}

function range(from: string, to: string): [number, number] {
  const result: [number, number] = [number(from), number(to)];
  if (result[0] >= result[1]) throw new Error(`The range ${from.trim()} to ${to.trim()} must go up`);
  return result;
}

export function parsePlot(source: string): Plot {
  const plot: Plot = { x: [-5, 5], curves: [], knobs: [], values: {} };
  const needed = new Set<string>();
  for (const raw of source.split("\n")) {
    const line = raw.replace(/#.*/, "").trim();
    if (!line) continue;
    const title = /^title\s*[:=]\s*(.+)$/i.exec(line);
    const span = /^([xy])\s*=\s*(.+?)\.\.(.+)$/.exec(line);
    const knob = /^([a-z]\w*)\s*=\s*(.+?)\s*\[(.+),(.+)\]$/i.exec(line);
    const named = /^([a-z]\w*)\s*(\(x\))?\s*=\s*(.+)$/i.exec(line);
    if (title) plot.title = title[1];
    else if (span) plot[span[1] as "x" | "y"] = range(span[2], span[3]);
    else if (knob) {
      const [, name, value, from, to] = knob;
      checkName(name);
      const [min, max] = range(from, to);
      plot.knobs.push({ name, min, max });
      plot.values[name] = number(value);
    } else {
      const { formula, names } = compile(named ? named[3] : line);
      if (named && named[1] !== "y" && !named[2] && !names.has("x")) {
        checkName(named[1]);
        plot.values[named[1]] = number(named[3]);
        continue;
      }
      names.forEach((name) => needed.add(name));
      const label = !named ? line : named[1] === "y" ? named[3] : named[1] + (named[2] ?? "");
      plot.curves.push({ label, formula });
    }
  }
  if (!plot.curves.length) throw new Error("Write a formula, such as y = sin(x)");
  for (const name of needed)
    if (name !== "x" && !Object.hasOwn(plot.values, name))
      throw new Error(`Give ${name} a value, such as ${name} = 1 or ${name} = 1 [0, 5]`);
  return plot;
}

function checkName(name: string) {
  if (name === "x" || name === "y" || Object.hasOwn(FUNCTIONS, name) || Object.hasOwn(CONSTANTS, name))
    throw new Error(`"${name}" already has a meaning, so pick another name`);
}

const STEPS = 600;

/** Turns the formulas into chart data, with a gap wherever a curve jumps or has no value. */
export function plotSpec(plot: Plot, values: Values): Spec {
  const [from, to] = plot.x;
  const heights: number[] = [];
  let broken = false;
  const data = plot.curves.map(({ label, formula }) => {
    const x: number[] = [];
    const y: (number | null)[] = [];
    let last: number | null = null;
    for (let i = 0; i <= STEPS; i++) {
      const at = from + ((to - from) * i) / STEPS;
      const value = formula({ ...values, x: at });
      const jumps =
        last !== null && Math.sign(value) !== Math.sign(last) && Math.abs(value - last) > (to - from) * 2;
      const gap = !Number.isFinite(value) || jumps;
      if (gap) broken = true;
      x.push(at);
      y.push(gap ? null : value);
      if (!gap) heights.push(value);
      last = Number.isFinite(value) ? value : null;
    }
    return { x, y, name: label, type: "scatter", mode: "lines", xhoverformat: ".3~g", yhoverformat: ".3~g" };
  });
  const yaxis: { range?: [number, number] } = {};
  if (plot.y) yaxis.range = plot.y;
  else if (broken && heights.length) {
    // Near an asymptote the curve runs off to infinity, which would flatten everything else.
    heights.sort((a, b) => a - b);
    const low = heights[Math.floor(heights.length * 0.05)];
    const high = heights[Math.floor(heights.length * 0.95)];
    const room = (high - low) / 4 || 1;
    yaxis.range = [Math.max(heights[0], low) - room, Math.min(heights[heights.length - 1], high) + room];
  }
  return {
    data,
    layout: {
      ...(plot.title ? { title: plot.title } : {}),
      hovermode: "x unified",
      showlegend: data.length > 1,
      legend: { orientation: "h", y: -0.15, yanchor: "top" },
      yaxis,
    },
  };
}
