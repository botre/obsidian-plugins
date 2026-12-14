type Options = Record<string, unknown>;

export interface Spec {
  data: unknown[];
  layout?: Options;
  config?: Options;
}

export interface PlotlyEngine {
  react(el: HTMLElement, data: unknown[], layout: Options, config: Options): Promise<unknown>;
  Plots: { resize(el: HTMLElement): void };
  purge(el: HTMLElement): void;
}

function isOptions(value: unknown): value is Options {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readSpec(value: unknown): Spec {
  if (!isOptions(value) || !Array.isArray(value.data)) throw new Error("A chart needs a list of data");
  const { data, layout, config } = value;
  if (layout != null && !isOptions(layout)) throw new Error("Chart layout must be an object");
  if (config != null && !isOptions(config)) throw new Error("Chart config must be an object");
  return { data, ...(layout && { layout }), ...(config && { config }) };
}

/** Plotly 3 stopped accepting plain strings as titles, which existing notes use. */
export function fixTitles(value: Options): Options {
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [
      k,
      k === "title" && typeof v === "string" ? { text: v } : isOptions(v) ? fixTitles(v) : v,
    ]),
  );
}

function merge(base: Options, over: Options): Options {
  const entries = Object.entries(over).filter(([, value]) => value != null);
  const overrides = Object.fromEntries(
    entries.map(([key, value]) => {
      const current = base[key];
      return [key, isOptions(current) && isOptions(value) ? merge(current, value) : value];
    }),
  );
  return { ...base, ...overrides };
}

function themed(el: HTMLElement) {
  const probe = el.appendChild(document.createElement("i"));
  // Plotly cannot parse CSS variables, so each one is resolved to a plain color.
  const color = (name: string) => {
    probe.style.color = `var(${name})`;
    return getComputedStyle(probe).color;
  };
  const grid = color("--background-modifier-border");
  const axis = {
    gridcolor: grid,
    linecolor: grid,
    zerolinecolor: color("--text-faint"),
    automargin: true,
    ticks: "",
    title: { standoff: 14 },
  };
  const result = {
    paper_bgcolor: "rgba(0,0,0,0)",
    plot_bgcolor: "rgba(0,0,0,0)",
    font: { family: getComputedStyle(el).fontFamily, size: 13, color: color("--text-muted") },
    colorway: [
      "--interactive-accent",
      "--color-orange",
      "--color-green",
      "--color-pink",
      "--color-cyan",
      "--color-yellow",
      "--color-red",
    ].map(color),
    xaxis: axis,
    yaxis: axis,
    margin: { t: 24, r: 16, b: 48, l: 56 },
    hoverlabel: {
      bgcolor: color("--background-secondary"),
      bordercolor: grid,
      font: { family: getComputedStyle(el).fontFamily, size: 13, color: color("--text-normal") },
      namelength: -1,
    },
    title: { font: { size: 15, color: color("--text-normal") }, x: 0, xref: "paper", xanchor: "left" },
    height: 340,
    autosize: true,
  };
  probe.remove();
  return result;
}

export function drawChart(Plotly: PlotlyEngine, el: HTMLElement, spec: Spec) {
  const user = fixTitles(spec.layout ?? {});
  const layout = merge(themed(el), user);
  if (typeof layout.width === "number" && layout.width > el.clientWidth) delete layout.width;
  if (user.title && !user.margin && isOptions(layout.margin)) layout.margin.t = 48;
  const config = {
    displayModeBar: false,
    ...spec.config,
  };
  return Plotly.react(el, spec.data, layout, config);
}
