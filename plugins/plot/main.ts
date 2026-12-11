import { parseYaml, Plugin } from "obsidian";
import { registerBlock } from "../../shared/block";
import { lazyEngine } from "../../shared/engine";
import { drawChart, type Spec } from "./chart";
import { parsePlot, plotSpec } from "./formula";

export default class PlotPlugin extends Plugin {
  private engine = lazyEngine<{ default: any }>(this);

  onload() {
    registerBlock(this, "plotly", async (source, el) => {
      const read = () => parseYaml(source.replace(/\t/g, "  ")) as Spec;
      if (!Array.isArray(read()?.data)) throw new Error("A chart needs a list of data");
      return (await this.mount(el, read)).destroy;
    });

    registerBlock(this, "plot", async (source, el) => {
      const plot = parsePlot(source);
      const values = { ...plot.values };
      const knobs = el.createDiv({ cls: "botre-knobs" });
      const chart = await this.mount(el, () => plotSpec(plot, values));
      for (const { name, min, max } of plot.knobs) {
        const label = knobs.createEl("label");
        label.createSpan({ text: name });
        const input = label.createEl("input", {
          type: "range",
          attr: { min, max, step: (max - min) / 200, value: values[name] },
        });
        const shown = label.createSpan({ cls: "botre-knob-value" });
        const show = () => shown.setText(String(Number(values[name].toPrecision(3))));
        input.addEventListener("input", () => {
          values[name] = Number(input.value);
          show();
          chart.draw();
        });
        show();
      }
      return chart.destroy;
    });
  }

  /** Draws a chart that follows the width of the note and the theme. */
  private async mount(el: HTMLElement, spec: () => Spec) {
    const Plotly = (await this.engine()).default;
    const chart = el.createDiv({ cls: "botre-chart" });
    let width = 0;
    const draw = () => {
      if (width) void drawChart(Plotly, chart, spec());
    };
    const resize = new ResizeObserver(([entry]) => {
      const now = Math.round(entry.contentRect.width);
      if (!now || now === width) return;
      const first = !width;
      width = now;
      if (first) draw();
      else Plotly.Plots.resize(chart);
    });
    resize.observe(chart);
    const theme = this.app.workspace.on("css-change", draw);
    const destroy = () => {
      resize.disconnect();
      this.app.workspace.offref(theme);
      Plotly.purge(chart);
    };
    return { draw, destroy };
  }
}
