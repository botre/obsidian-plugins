import { parseYaml, Plugin } from "obsidian";
import { registerBlock } from "../../shared/block";
import { lazyEngine } from "../../shared/engine";
import { drawChart, type Spec } from "./chart";

export default class PlotlyPlugin extends Plugin {
  onload() {
    const engine = lazyEngine<{ default: any }>(this);
    registerBlock(this, "plotly", async (source, el) => {
      const read = () => parseYaml(source.replace(/\t/g, "  ")) as Spec;
      if (!Array.isArray(read()?.data)) throw new Error("A chart needs a list of data");
      const Plotly = (await engine()).default;
      const chart = el.createDiv({ cls: "botre-chart" });
      let width = 0;
      const draw = () => void drawChart(Plotly, chart, read());
      const resize = new ResizeObserver(([entry]) => {
        const now = Math.round(entry.contentRect.width);
        if (!now || now === width) return;
        if (width) Plotly.Plots.resize(chart);
        else draw();
        width = now;
      });
      resize.observe(chart);
      const theme = this.app.workspace.on("css-change", () => width && draw());
      return () => {
        resize.disconnect();
        this.app.workspace.offref(theme);
        Plotly.purge(chart);
      };
    });
  }
}
