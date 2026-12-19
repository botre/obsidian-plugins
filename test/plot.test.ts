import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { fixTitles, readSpec } from "../plugins/plot/chart.ts";
import { compile, parsePlot, plotSpec } from "../plugins/plot/formula.ts";

describe("Plot", () => {
  test("converts legacy chart and axis titles", () => {
    assert.deepEqual(fixTitles({ title: "T", xaxis: { title: "x" } }), {
      title: { text: "T" },
      xaxis: { title: { text: "x" } },
    });
  });

  test("evaluates implicit products and operator precedence", () => {
    const value = (source: string, x = 0) => compile(source).formula({ x });
    assert.equal(value("2x^2 + 1", 3), 19);
    assert.equal(value("-x^2", 3), -9);
    assert.equal(value("2^3^2"), 512);
    assert.equal(value("1 - 2 - 3"), -4);
    assert.equal(value("12 / 2 / 3"), 2);
    assert.equal(value("max(0, x)(x + 1)", 2), 6);
    assert.equal(value("2pi"), 2 * Math.PI);
  });

  test("rejects malformed formulas", () => {
    for (const bad of ["sin x", "(1", "1 +", "x $ 2", "2 3)", ""]) assert.throws(() => compile(bad), bad);
  });

  test("parses named curves and sliders", () => {
    const plot = parsePlot(
      "title: Wave\nx = -2pi..2pi\ny = a*sin(x) # wave\nf(x) = x^2\na = 1 [0, 3]\nb = 2",
    );
    assert.deepEqual(
      [plot.title, plot.curves.map((c) => c.label), plot.knobs, plot.values],
      ["Wave", ["a*sin(x)", "f(x)"], [{ name: "a", min: 0, max: 3 }], { a: 1, b: 2 }],
    );
  });

  test("rejects invalid plot definitions", () => {
    assert.throws(() => parsePlot("y = a*x"), /Give a a value/);
    assert.throws(() => parsePlot("x = 5..1\ny = x"), /must go up/);
    assert.throws(() => parsePlot("a = 1"), /Write a formula/);
    assert.throws(() => parsePlot("sin = 1\ny = x"), /already has a meaning/);
  });

  test("limits the vertical range near a pole", () => {
    const { data, layout } = plotSpec(parsePlot("y = 1/x"), {});
    assert.ok(data[0].y.includes(null));
    assert.ok(layout.yaxis.range);
    assert.ok(layout.yaxis.range[1] < 50);
  });

  test("leaves gaps outside the domain", () => {
    const [root] = plotSpec(parsePlot("x = -1..1\ny = sqrt(x)"), {}).data;
    assert.equal(root.y[0], null);
    assert.equal(root.y.at(-1), 1);
  });

  test("uses slider values and explicit axis limits", () => {
    const smooth = plotSpec(parsePlot("y = a*x\na = 2 [0, 5]"), { a: 3 });
    assert.equal(smooth.data[0].y.at(-1), 15);
    assert.ok(!smooth.data[0].y.includes(null));
    assert.equal(smooth.layout.yaxis.range, undefined);
    assert.deepEqual(plotSpec(parsePlot("y = tan(x)\ny = -2..2"), {}).layout.yaxis.range, [-2, 2]);
  });

  test("validates the chart before it reaches Plotly", () => {
    const data = [{ x: [1], y: [2] }];
    assert.deepEqual(readSpec({ data }), { data });
    for (const value of [null, {}, { data: "x" }, { data, layout: 1 }, { data, config: [] }])
      assert.throws(() => readSpec(value));
  });
});
