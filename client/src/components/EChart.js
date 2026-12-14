// ---------------------------------------------------------------
// client/src/components/EChart.js – tiny React wrapper around
// Apache ECharts. Only the pieces we actually use are registered,
// so the bundle stays reasonably small.
// ---------------------------------------------------------------

import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
} from "react";

import * as echarts from "echarts/core";
import { BarChart, LineChart } from "echarts/charts";
import {
  DataZoomComponent,
  GridComponent,
  LegendComponent,
  MarkLineComponent,
  ToolboxComponent,
  TooltipComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import { UniversalTransition } from "echarts/features";

echarts.use([
  LineChart,
  BarChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  DataZoomComponent,
  ToolboxComponent,
  MarkLineComponent,
  UniversalTransition,
  CanvasRenderer,
]);

const EChart = forwardRef(function EChart(
  { option, height = 380, ariaLabel = "Chart", onDataZoom },
  ref
) {
  const containerRef = useRef(null);
  const chartRef = useRef(null);

  // Expose a couple of imperative helpers (reset zoom, resize).
  useImperativeHandle(
    ref,
    () => ({
      getInstance: () => chartRef.current,
      resetZoom: () => {
        chartRef.current?.dispatchAction({
          type: "dataZoom",
          start: 0,
          end: 100,
        });
      },
    }),
    []
  );

  // Create the chart once and keep it sized to its container.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;

    const chart = echarts.init(el, null, { renderer: "canvas" });
    chartRef.current = chart;

    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(el);

    return () => {
      observer.disconnect();
      chart.dispose();
      chartRef.current = null;
    };
  }, []);

  // Replace the whole option whenever the memoised option changes.
  // `notMerge` keeps stale series from lingering when switching views.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !option) return;
    chart.setOption(option, { notMerge: true });
  }, [option]);

  // Subscribe to zoom events without touching the option, so the
  // summary panel can follow the visible window while the chart keeps
  // its own zoom state.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !onDataZoom) return undefined;

    chart.on("datazoom", onDataZoom);
    return () => chart.off("datazoom", onDataZoom);
  }, [onDataZoom]);

  return (
    <div
      ref={containerRef}
      className="echart-canvas"
      style={{ width: "100%", height }}
      role="img"
      aria-label={ariaLabel}
    />
  );
});

export default EChart;
