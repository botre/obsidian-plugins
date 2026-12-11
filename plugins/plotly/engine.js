import Plotly from "plotly.js/lib/core";
import bar from "plotly.js/lib/bar";
import barpolar from "plotly.js/lib/barpolar";
import box from "plotly.js/lib/box";
import contour from "plotly.js/lib/contour";
import heatmap from "plotly.js/lib/heatmap";
import histogram from "plotly.js/lib/histogram";
import pie from "plotly.js/lib/pie";
import scatterpolar from "plotly.js/lib/scatterpolar";
import violin from "plotly.js/lib/violin";

Plotly.register([bar, barpolar, box, contour, heatmap, histogram, pie, scatterpolar, violin]);

export default Plotly;
