export interface Spec {
  data?: any[];
  layout?: any;
  config?: any;
}

/** Plotly 3 stopped accepting plain strings as titles, which existing notes use. */
export function fixTitles(value: any): any {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [
      k,
      k === "title" && typeof v === "string" ? { text: v } : fixTitles(v),
    ]),
  );
}

function merge(base: any, over: any): any {
  if (!over || typeof over !== "object" || Array.isArray(over) || !base || typeof base !== "object")
    return over ?? base;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = merge(base[k], v);
  return out;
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

export function drawChart(Plotly: any, el: HTMLElement, spec: Spec, style: any = {}) {
  const user = fixTitles(spec.layout ?? {});
  const layout = merge(merge(themed(el), style), user);
  if (layout.width > el.clientWidth) delete layout.width;
  if (user.title && !user.margin) layout.margin.t = 48;
  const config = {
    displayModeBar: false,
    ...spec.config,
  };
  return Plotly.react(el, fixTitles({ d: spec.data ?? [] }).d, layout, config);
}
