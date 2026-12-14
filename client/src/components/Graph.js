// ---------------------------------------------------------------
// client/src/components/Graph.js – interactive financial dashboard
// ---------------------------------------------------------------
// Powered by Apache ECharts. Compared with the old Recharts version
// this adds:
//   • a selectable date range (quick presets + custom start/end)
//   • drag-to-zoom / scroll-to-zoom / range slider
//   • a period summary: gain/loss, % change, max drawdown, worst drop
//   • a combined CAD + USD stocks line
//   • a per-snapshot change view and a drawdown-from-peak view
// ---------------------------------------------------------------

import React, { useCallback, useMemo, useRef, useState } from "react";

import EChart from "./EChart";
import { num } from "../config/fields";
import "../css/Graph.css";

const COLORS = {
  networth: "#2c3e50",
  grossworth: "#16a085",
  assets: "#3498db",
  liabilities: "#e74c3c",
  cashOnHand: "#1abc9c",
  cashInBank: "#2980b9",
  receivable: "#9b59b6",
  canada: "#e67e22",
  us: "#e74c3c",
  stocks: "#8e44ad",
  positive: "#27ae60",
  negative: "#e74c3c",
  neutral: "#94a3b8",
  axis: "#d7e0e8",
  axisText: "#64748b",
  grid: "#eef2f6",
};

const PRESETS = [
  { key: "1m", label: "1M", months: 1 },
  { key: "3m", label: "3M", months: 3 },
  { key: "6m", label: "6M", months: 6 },
  { key: "ytd", label: "YTD" },
  { key: "1y", label: "1Y", months: 12 },
  { key: "all", label: "All" },
];

const VIEWS = [
  { key: "overview", label: "Overview" },
  { key: "networth", label: "Net Worth" },
  { key: "assets", label: "Assets" },
  { key: "liabilities", label: "Liabilities" },
  { key: "stocks", label: "Stocks" },
  { key: "change", label: "Change" },
  { key: "drawdown", label: "Drawdown" },
];

const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

const moneyExact = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const compactMoney = (value) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return "";
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs >= 1_000_000) {
    return `${sign}$${(abs / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1)}M`;
  }
  if (abs >= 1_000) {
    return `${sign}$${(abs / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}k`;
  }
  return `${sign}$${abs.toFixed(0)}`;
};

const signedMoney = (value) => {
  const n = num(value);
  if (n === 0) return money.format(0);
  return `${n > 0 ? "+" : "-"}${money.format(Math.abs(n))}`;
};

const signedPct = (value) => `${value > 0 ? "+" : ""}${value.toFixed(1)}%`;

const hexToRgba = (hex, alpha) => {
  const raw = hex.replace("#", "");
  const full =
    raw.length === 3
      ? raw
          .split("")
          .map((c) => c + c)
          .join("")
      : raw;
  const int = parseInt(full, 16);
  const r = (int >> 16) & 255;
  const g = (int >> 8) & 255;
  const b = int & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

const areaGradient = (color) => ({
  type: "linear",
  x: 0,
  y: 0,
  x2: 0,
  y2: 1,
  colorStops: [
    { offset: 0, color: hexToRgba(color, 0.24) },
    { offset: 1, color: hexToRgba(color, 0.01) },
  ],
});

const startOfDay = (value) => {
  const d = new Date(value);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

const endOfDay = (value) => {
  const d = new Date(value);
  d.setHours(23, 59, 59, 999);
  return d.getTime();
};

const toInputDate = (value) => {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

const parseInputDate = (value, isEnd = false) => {
  if (!value) return null;
  const [y, m, d] = value.split("-").map(Number);
  if (!y || !m || !d) return null;
  return isEnd
    ? new Date(y, m - 1, d, 23, 59, 59, 999).getTime()
    : new Date(y, m - 1, d).getTime();
};

const toTimestamp = (value) => {
  if (typeof value === "number") return value;
  const t = new Date(value).getTime();
  return Number.isFinite(t) ? t : NaN;
};

const formatLongDate = (value) =>
  new Date(value).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });

// -----------------------------------------------------------------
// Data preparation
// -----------------------------------------------------------------
const buildRows = (networths = []) => {
  const rows = (Array.isArray(networths) ? networths : [])
    .map((row) => {
      const ts = new Date(row.today_date).getTime();
      if (!Number.isFinite(ts)) return null;

      const cash_on_hand = num(row.cash_on_hand);
      const cash_in_bank = num(row.cash_in_bank);
      const accounts_receivable = num(row.accounts_receivable);
      const canada_stock = num(row.canada_stock);
      const us_stock = num(row.us_stock);
      const liabilities = num(row.accounts_payable);

      const assets =
        cash_on_hand +
        cash_in_bank +
        accounts_receivable +
        canada_stock +
        us_stock;

      const hasStoredNetworth =
        row.total_networth !== null &&
        row.total_networth !== undefined &&
        row.total_networth !== "";

      const networth = hasStoredNetworth
        ? num(row.total_networth)
        : assets - liabilities;

      return {
        id: row.networth_id,
        ts,
        cash_on_hand,
        cash_in_bank,
        accounts_receivable,
        canada_stock,
        us_stock,
        stocks: canada_stock + us_stock,
        assets,
        liabilities,
        networth,
        grossworth: networth + liabilities,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.ts - b.ts);

  let previous = null;
  let peak = null;

  return rows.map((row) => {
    const delta = previous === null ? 0 : row.networth - previous;
    const pctChange =
      previous === null || previous === 0
        ? null
        : (delta / Math.abs(previous)) * 100;

    peak = peak === null ? row.networth : Math.max(peak, row.networth);
    const drawdown = row.networth - peak;
    const drawdownPct = peak === 0 ? 0 : (drawdown / Math.abs(peak)) * 100;

    previous = row.networth;

    return {
      ...row,
      delta,
      pctChange,
      peak,
      drawdown,
      drawdownPct,
    };
  });
};

const computePeriod = (rows) => {
  if (!rows.length) return null;

  const first = rows[0];
  const last = rows[rows.length - 1];
  const change = last.networth - first.networth;
  const changePct =
    first.networth === 0 ? null : (change / Math.abs(first.networth)) * 100;

  let high = first;
  let low = first;
  let peak = first;
  let maxDrawdown = 0;
  let maxDrawdownPct = 0;
  let drawdownPeak = first;
  let drawdownTrough = first;
  let best = null;
  let worst = null;

  rows.forEach((row, index) => {
    if (row.networth > high.networth) high = row;
    if (row.networth < low.networth) low = row;
    if (row.networth > peak.networth) peak = row;

    const dd = row.networth - peak.networth;
    if (dd < maxDrawdown) {
      maxDrawdown = dd;
      maxDrawdownPct =
        peak.networth === 0 ? 0 : (dd / Math.abs(peak.networth)) * 100;
      drawdownPeak = peak;
      drawdownTrough = row;
    }

    if (index > 0) {
      const interval = row.networth - rows[index - 1].networth;
      if (best === null || interval > best.amount) {
        best = { amount: interval, row };
      }
      if (worst === null || interval < worst.amount) {
        worst = { amount: interval, row };
      }
    }
  });

  return {
    first,
    last,
    change,
    changePct,
    high,
    low,
    count: rows.length,
    maxDrawdown,
    maxDrawdownPct,
    drawdownPeak,
    drawdownTrough,
    best,
    worst,
  };
};

// -----------------------------------------------------------------
// Component
// -----------------------------------------------------------------
const NetWorthGraph = ({ networths }) => {
  const chartRef = useRef(null);

  const [view, setView] = useState("overview");
  const [range, setRange] = useState({ preset: "all", start: "", end: "" });
  const [zoomWindow, setZoomWindow] = useState(null);

  const rows = useMemo(() => buildRows(networths), [networths]);

  // -----------------------------------------------------------------
  // Selected range – presets are anchored to the latest snapshot so a
  // quiet month does not produce an empty chart.
  // -----------------------------------------------------------------
  const bounds = useMemo(() => {
    if (!rows.length) return null;

    const firstTs = rows[0].ts;
    const lastTs = rows[rows.length - 1].ts;

    if (range.preset === "custom") {
      const customStart = parseInputDate(range.start);
      const customEnd = parseInputDate(range.end, true);
      const start = customStart ?? firstTs;
      const end = customEnd ?? lastTs;
      return { start: Math.min(start, end), end: Math.max(start, end) };
    }

    if (range.preset === "all") {
      return { start: startOfDay(firstTs), end: endOfDay(lastTs) };
    }

    const endDate = new Date(lastTs);
    let startDate;

    if (range.preset === "ytd") {
      startDate = new Date(endDate.getFullYear(), 0, 1);
    } else {
      const preset = PRESETS.find((p) => p.key === range.preset);
      const months = preset?.months ?? 12;
      startDate = new Date(endDate);
      startDate.setMonth(startDate.getMonth() - months);
    }

    return { start: startOfDay(startDate), end: endOfDay(endDate) };
  }, [rows, range]);

  const filtered = useMemo(() => {
    if (!bounds) return [];
    return rows.filter((row) => row.ts >= bounds.start && row.ts <= bounds.end);
  }, [rows, bounds]);

  const startInputValue = bounds ? toInputDate(bounds.start) : "";
  const endInputValue = bounds ? toInputDate(bounds.end) : "";

  // -----------------------------------------------------------------
  // Stats follow the range slider too, so dragging the slider over a
  // losing stretch immediately answers "how much did I lose here?".
  // -----------------------------------------------------------------
  const statsRows = useMemo(() => {
    if (!zoomWindow) return filtered;
    const visible = filtered.filter(
      (row) => row.ts >= zoomWindow.start && row.ts <= zoomWindow.end
    );
    return visible.length ? visible : filtered;
  }, [filtered, zoomWindow]);

  const period = useMemo(() => computePeriod(statsRows), [statsRows]);

  const handlePreset = (preset) => {
    setRange({ preset, start: "", end: "" });
    setZoomWindow(null);
  };

  const handleStartChange = (event) => {
    setRange({
      preset: "custom",
      start: event.target.value,
      end: endInputValue,
    });
    setZoomWindow(null);
  };

  const handleEndChange = (event) => {
    setRange({
      preset: "custom",
      start: startInputValue,
      end: event.target.value,
    });
    setZoomWindow(null);
  };

  const handleDataZoom = useCallback(
    (event) => {
      if (!filtered.length) return;

      const detail = event.batch?.[0] ?? event;
      const min = filtered[0].ts;
      const max = filtered[filtered.length - 1].ts;

      let start = toTimestamp(detail.startValue);
      let end = toTimestamp(detail.endValue);

      if (!Number.isFinite(start) || !Number.isFinite(end)) {
        const startPct = Number.isFinite(detail.start) ? detail.start : 0;
        const endPct = Number.isFinite(detail.end) ? detail.end : 100;
        start = min + ((max - min) * startPct) / 100;
        end = min + ((max - min) * endPct) / 100;
      }

      const isFull = start <= min + 1000 && end >= max - 1000;
      setZoomWindow(isFull ? null : { start, end });
    },
    [filtered]
  );

  const resetZoom = useCallback(() => {
    chartRef.current?.resetZoom();
    setZoomWindow(null);
  }, []);

  // -----------------------------------------------------------------
  // Chart option
  // -----------------------------------------------------------------
  const chartOption = useMemo(() => {
    if (!filtered.length) return null;

    const spansYears =
      filtered.length > 1 &&
      new Date(filtered[0].ts).getFullYear() !==
        new Date(filtered[filtered.length - 1].ts).getFullYear();

    const dateLabel = (value) => {
      const d = new Date(value);
      if (Number.isNaN(d.getTime())) return "";
      return d.toLocaleDateString(
        undefined,
        spansYears
          ? { month: "short", year: "numeric" }
          : { month: "short", day: "numeric" }
      );
    };

    const toData = (key) => filtered.map((row) => [row.ts, row[key]]);

    const makeLine = (name, key, color, options = {}) => {
      const {
        width = 2,
        area = false,
        dashed = false,
        showSymbol = false,
      } = options;

      return {
        name,
        type: "line",
        data: toData(key),
        symbol: "circle",
        symbolSize: 6,
        showSymbol,
        connectNulls: true,
        lineStyle: {
          width,
          color,
          type: dashed ? "dashed" : "solid",
        },
        itemStyle: { color, borderColor: "#ffffff", borderWidth: 1 },
        emphasis: { focus: "series" },
        ...(area ? { areaStyle: { color: areaGradient(color) } } : {}),
      };
    };

    const netWorthSeries = makeLine("Net worth", "networth", COLORS.networth, {
      width: 3,
      area: true,
      showSymbol: filtered.length <= 80,
    });

    const grossWorthSeries = makeLine(
      "Gross worth",
      "grossworth",
      COLORS.grossworth,
      { width: 2 }
    );

    const totalAssetsSeries = makeLine(
      "Total assets",
      "assets",
      COLORS.assets,
      { width: 1.5, dashed: true }
    );

    const liabilitiesLine = makeLine(
      "Liabilities",
      "liabilities",
      COLORS.liabilities,
      { width: 2 }
    );

    const assetSeries = [
      ["Cash on hand", "cash_on_hand", COLORS.cashOnHand],
      ["Cash in bank", "cash_in_bank", COLORS.cashInBank],
      ["Accounts receivable", "accounts_receivable", COLORS.receivable],
      ["Canada stocks", "canada_stock", COLORS.canada],
      ["US stocks", "us_stock", COLORS.us],
    ].map(([name, key, color]) => ({
      name,
      type: "line",
      stack: "assets",
      data: toData(key),
      symbol: "none",
      lineStyle: { width: 1, color },
      itemStyle: { color },
      areaStyle: { color, opacity: 0.55 },
      emphasis: { focus: "series" },
    }));

    const totalStocksSeries = makeLine(
      "Total stocks (CAD+USD)",
      "stocks",
      COLORS.stocks,
      { width: 3, area: true, showSymbol: filtered.length <= 80 }
    );

    const canadaStocksSeries = makeLine(
      "Canada stocks",
      "canada_stock",
      COLORS.canada,
      { width: 2 }
    );

    const usStocksSeries = makeLine("US stocks", "us_stock", COLORS.us, {
      width: 2,
    });

    const changeSeries = {
      name: "Change per snapshot",
      type: "bar",
      data: filtered.map((row, index) => {
        const delta =
          index === 0 ? 0 : row.networth - filtered[index - 1].networth;
        const color =
          delta > 0
            ? COLORS.positive
            : delta < 0
              ? COLORS.negative
              : COLORS.neutral;

        return {
          value: [row.ts, delta],
          itemStyle: {
            color,
            borderRadius: delta >= 0 ? [3, 3, 0, 0] : [0, 0, 3, 3],
          },
        };
      }),
      barMaxWidth: 30,
      emphasis: { focus: "series" },
      markLine: {
        silent: true,
        symbol: "none",
        lineStyle: { color: COLORS.neutral, type: "dashed", width: 1 },
        label: { show: false },
        data: [{ yAxis: 0 }],
      },
    };

    const drawdownSeries = {
      name: "Drawdown from peak",
      type: "line",
      data: filtered.map((row) => [row.ts, row.drawdown]),
      symbol: "circle",
      symbolSize: 5,
      showSymbol: filtered.length <= 80,
      lineStyle: { width: 2, color: COLORS.negative },
      itemStyle: {
        color: COLORS.negative,
        borderColor: "#ffffff",
        borderWidth: 1,
      },
      areaStyle: { color: areaGradient(COLORS.negative) },
      emphasis: { focus: "series" },
      markLine: {
        silent: true,
        symbol: "none",
        lineStyle: { color: COLORS.neutral, type: "dashed", width: 1 },
        label: { show: false },
        data: [{ yAxis: 0 }],
      },
    };

    let series;
    switch (view) {
      case "networth":
        series = [netWorthSeries, grossWorthSeries];
        break;
      case "assets":
        series = assetSeries;
        break;
      case "liabilities":
        series = [
          makeLine("Liabilities", "liabilities", COLORS.liabilities, {
            width: 2.5,
            area: true,
            showSymbol: filtered.length <= 80,
          }),
        ];
        break;
      case "stocks":
        series = [totalStocksSeries, canadaStocksSeries, usStocksSeries];
        break;
      case "change":
        series = [changeSeries];
        break;
      case "drawdown":
        series = [drawdownSeries];
        break;
      case "overview":
      default:
        series = [netWorthSeries, totalAssetsSeries, liabilitiesLine];
        break;
    }

    const zeroBased =
      view === "assets" || view === "change" || view === "drawdown";

    // A compact "$34k" axis is unreadable when the whole series sits
    // between $33.6k and $33.9k, so use full dollars for smaller values.
    const seriesValues = series.flatMap((item) =>
      item.data.map((datum) => {
        if (Array.isArray(datum)) return datum[1];
        if (datum && typeof datum === "object" && Array.isArray(datum.value)) {
          return datum.value[1];
        }
        return datum;
      })
    );

    const largestValue = seriesValues.reduce((max, value) => {
      const n = Math.abs(Number(value));
      return Number.isFinite(n) ? Math.max(max, n) : max;
    }, 0);

    const axisValueFormatter =
      largestValue > 0 && largestValue < 100_000
        ? (value) => money.format(value)
        : compactMoney;

    const tooltipFormatter = (params) => {
      if (!Array.isArray(params) || !params.length) return "";

      const row = filtered[params[0].dataIndex];
      if (!row) return "";

      const title = new Date(row.ts).toLocaleDateString(undefined, {
        weekday: "short",
        year: "numeric",
        month: "short",
        day: "numeric",
      });

      const lines = params
        .filter((p) => p.value !== null && p.value !== undefined)
        .map((p) => {
          const raw = Array.isArray(p.value) ? p.value[1] : p.value;
          return `<div class="nw-tooltip-row">
            <span class="nw-tooltip-dot" style="background:${p.color}"></span>
            <span class="nw-tooltip-name">${p.seriesName}</span>
            <span class="nw-tooltip-value">${moneyExact.format(num(raw))}</span>
          </div>`;
        })
        .join("");

      let footer = "";

      if (view === "stocks") {
        const total = row.canada_stock + row.us_stock;
        const canadaShare = total ? (row.canada_stock / total) * 100 : 0;
        footer = `Combined ${money.format(total)} · Canada ${canadaShare.toFixed(
          0
        )}% / US ${(100 - canadaShare).toFixed(0)}%`;
      } else if (view === "drawdown") {
        footer = `<strong class="nw-neg">${row.drawdownPct.toFixed(
          1
        )}%</strong> below the peak of ${money.format(row.peak)}`;
      } else if (view === "change") {
        const index = params[0].dataIndex;
        const previous = index > 0 ? filtered[index - 1] : null;
        const interval = previous ? row.networth - previous.networth : null;
        const intervalPct =
          previous && previous.networth !== 0
            ? (interval / Math.abs(previous.networth)) * 100
            : null;

        footer =
          interval === null
            ? "First snapshot in range"
            : `Change vs previous: <strong class="${
                interval >= 0 ? "nw-pos" : "nw-neg"
              }">${signedMoney(interval)}</strong>${
                intervalPct === null ? "" : ` (${signedPct(intervalPct)})`
              }`;
      } else if (view === "assets") {
        footer = `Total assets ${money.format(row.assets)}`;
      } else if (view === "liabilities") {
        footer = row.assets
          ? `${((row.liabilities / row.assets) * 100).toFixed(
              1
            )}% of total assets`
          : "No assets recorded";
      } else {
        footer = `Δ vs previous: <strong class="${
          row.delta >= 0 ? "nw-pos" : "nw-neg"
        }">${signedMoney(row.delta)}</strong>${
          row.pctChange === null ? "" : ` (${signedPct(row.pctChange)})`
        }`;
      }

      return `<div class="nw-tooltip">
        <div class="nw-tooltip-date">${title}</div>
        ${lines}
        ${footer ? `<div class="nw-tooltip-foot">${footer}</div>` : ""}
      </div>`;
    };

    return {
      animationDuration: 350,
      animationEasing: "cubicOut",
      color: [
        COLORS.networth,
        COLORS.grossworth,
        COLORS.assets,
        COLORS.liabilities,
        COLORS.canada,
        COLORS.us,
        COLORS.stocks,
      ],
      grid: {
        top: 52,
        left: 8,
        right: 14,
        bottom: 64,
        containLabel: true,
      },
      legend: {
        type: "scroll",
        top: 4,
        left: "center",
        icon: "circle",
        itemWidth: 8,
        itemHeight: 8,
        itemGap: 16,
        textStyle: { color: "#475569", fontSize: 11 },
        pageIconColor: "#334155",
        pageIconInactiveColor: "#cbd5e1",
        pageTextStyle: { color: "#64748b", fontSize: 11 },
      },
      toolbox: {
        right: 6,
        top: 0,
        itemSize: 14,
        iconStyle: { borderColor: "#94a3b8" },
        emphasis: { iconStyle: { borderColor: "#334155" } },
        feature: {
          dataZoom: {
            yAxisIndex: "none",
            title: { zoom: "Zoom", back: "Reset zoom" },
          },
          saveAsImage: {
            title: "Save image",
            name: "net-worth",
            pixelRatio: 2,
            backgroundColor: "#ffffff",
          },
        },
      },
      tooltip: {
        trigger: "axis",
        confine: true,
        backgroundColor: "rgba(255, 255, 255, 0.98)",
        borderColor: "#dbe4ec",
        borderWidth: 1,
        padding: 0,
        textStyle: { color: "#1f2d3d", fontSize: 12 },
        extraCssText:
          "border-radius:10px;box-shadow:0 12px 30px rgba(15,23,42,0.14);",
        axisPointer: {
          type: "cross",
          lineStyle: { color: "#94a3b8", type: "dashed" },
          crossStyle: { color: "#94a3b8", type: "dashed" },
          label: {
            backgroundColor: "#334155",
            borderRadius: 3,
            padding: [4, 6],
          },
        },
        formatter: tooltipFormatter,
      },
      xAxis: {
        type: "time",
        boundaryGap: view === "change",
        axisLine: { lineStyle: { color: COLORS.axis } },
        axisTick: { show: false },
        axisLabel: {
          color: COLORS.axisText,
          fontSize: 11,
          hideOverlap: true,
          formatter: dateLabel,
        },
        splitLine: { show: false },
      },
      yAxis: {
        type: "value",
        scale: !zeroBased,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: COLORS.axisText,
          fontSize: 11,
          formatter: axisValueFormatter,
        },
        splitLine: { lineStyle: { color: COLORS.grid } },
      },
      dataZoom: [
        {
          type: "inside",
          xAxisIndex: 0,
          filterMode: "filter",
          zoomOnMouseWheel: true,
          moveOnMouseMove: true,
          moveOnMouseWheel: false,
          preventDefaultMouseMove: true,
        },
        {
          type: "slider",
          xAxisIndex: 0,
          filterMode: "filter",
          height: 18,
          bottom: 8,
          borderColor: "transparent",
          backgroundColor: "#f1f5f9",
          fillerColor: "rgba(39, 174, 96, 0.16)",
          handleStyle: { color: "#27ae60", borderColor: "#219150" },
          moveHandleSize: 0,
          showDetail: false,
          brushSelect: false,
          labelFormatter: dateLabel,
        },
      ],
      series,
    };
  }, [filtered, view]);

  // -----------------------------------------------------------------
  // Render
  // -----------------------------------------------------------------
  if (rows.length < 2) {
    return (
      <div className="networth-graph">
        <h3>Financial Overview</h3>
        <p className="graph-placeholder">
          Add at least two snapshots to see the charts.
        </p>
      </div>
    );
  }

  const latest = rows[rows.length - 1];

  const chartLabel = `${
    VIEWS.find((v) => v.key === view)?.label ?? "Financial"
  } chart from ${formatLongDate(bounds.start)} to ${formatLongDate(
    bounds.end
  )}`;

  return (
    <div className="networth-graph">
      <div className="graph-head">
        <div>
          <h3>Financial Overview</h3>
          <p className="graph-sub">
            Interactive net worth, assets, liabilities and stock performance.
          </p>
        </div>
      </div>

      {/* View selector */}
      <div className="view-selector" role="group" aria-label="Chart view">
        {VIEWS.map((option) => (
          <button
            key={option.key}
            type="button"
            className={`view-btn ${view === option.key ? "active" : ""}`}
            aria-pressed={view === option.key}
            onClick={() => setView(option.key)}
          >
            {option.label}
          </button>
        ))}
      </div>

      {/* Date range selection */}
      <div className="graph-toolbar">
        <div className="range-presets" role="group" aria-label="Quick range">
          {PRESETS.map((preset) => (
            <button
              key={preset.key}
              type="button"
              className={`range-btn ${
                range.preset === preset.key ? "active" : ""
              }`}
              aria-pressed={range.preset === preset.key}
              onClick={() => handlePreset(preset.key)}
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="date-range">
          <label>
            <span>From</span>
            <input
              type="date"
              value={startInputValue}
              max={endInputValue}
              onChange={handleStartChange}
            />
          </label>
          <label>
            <span>To</span>
            <input
              type="date"
              value={endInputValue}
              min={startInputValue}
              onChange={handleEndChange}
            />
          </label>
        </div>
      </div>

      {/* Chart */}
      {filtered.length === 0 ? (
        <div className="chart-empty">
          <p>
            No snapshots between {startInputValue || "—"} and{" "}
            {endInputValue || "—"}.
          </p>
          <button
            type="button"
            className="view-btn"
            onClick={() => handlePreset("all")}
          >
            Show all time
          </button>
        </div>
      ) : (
        <EChart
          ref={chartRef}
          option={chartOption}
          onDataZoom={handleDataZoom}
          ariaLabel={chartLabel}
        />
      )}

      {/* Selected period summary */}
      {period && (
        <>
          <div className="period-stats">
            <div className="stat-card">
              <span className="stat-label">
                {period.change < 0
                  ? "Lost over period"
                  : period.change > 0
                    ? "Gained over period"
                    : "Change over period"}
              </span>
              <span
                className={`stat-value ${
                  period.change >= 0 ? "pos" : "neg"
                }`}
              >
                {signedMoney(period.change)}
              </span>
              <span className="stat-sub">
                {period.changePct === null
                  ? "—"
                  : signedPct(period.changePct)}{" "}
                · {period.count}{" "}
                {period.count === 1 ? "snapshot" : "snapshots"}
              </span>
            </div>

            <div className="stat-card">
              <span className="stat-label">Ending net worth</span>
              <span className="stat-value">
                {money.format(period.last.networth)}
              </span>
              <span className="stat-sub">
                Gross {money.format(period.last.grossworth)} ·{" "}
                {formatLongDate(period.last.ts)}
              </span>
            </div>

            <div className="stat-card">
              <span className="stat-label">Max drawdown</span>
              <span
                className={`stat-value ${
                  period.maxDrawdown < 0 ? "neg" : ""
                }`}
              >
                {period.maxDrawdown < 0
                  ? signedMoney(period.maxDrawdown)
                  : "None"}
              </span>
              <span className="stat-sub">
                {period.maxDrawdown < 0
                  ? `${period.maxDrawdownPct.toFixed(1)}% · ${formatLongDate(
                      period.drawdownPeak.ts
                    )} → ${formatLongDate(period.drawdownTrough.ts)}`
                  : "No decline from a peak"}
              </span>
            </div>

            <div className="stat-card">
              <span className="stat-label">Worst single drop</span>
              <span
                className={`stat-value ${
                  period.worst && period.worst.amount < 0 ? "neg" : ""
                }`}
              >
                {period.worst && period.worst.amount < 0
                  ? signedMoney(period.worst.amount)
                  : "None"}
              </span>
              <span className="stat-sub">
                {period.worst
                  ? `on ${formatLongDate(period.worst.row.ts)}`
                  : "Needs at least two snapshots"}
              </span>
            </div>
          </div>

          <div className="period-meta">
            <span>
              {formatLongDate(period.first.ts)} →{" "}
              {formatLongDate(period.last.ts)}
            </span>
            <span>
              High {money.format(period.high.networth)} (
              {formatLongDate(period.high.ts)})
            </span>
            <span>
              Low {money.format(period.low.networth)} (
              {formatLongDate(period.low.ts)})
            </span>
            {zoomWindow && (
              <button
                type="button"
                className="zoom-chip"
                onClick={resetZoom}
                title="Reset the chart zoom"
              >
                Zoomed · reset
              </button>
            )}
          </div>
        </>
      )}

      {view === "stocks" && (
        <p className="graph-hint">
          Combined total adds CAD and USD holdings at face value — no FX
          conversion is applied.
        </p>
      )}

      {view === "drawdown" && (
        <p className="graph-hint">
          Drawdown is measured from the highest net worth on record.
        </p>
      )}

      <p className="graph-hint">
        Scroll to zoom · drag to pan · drag the slider handles to focus a
        period · click a legend item to hide a series.
      </p>

      <div className="latest-snapshot">
        <span>
          <strong>Latest snapshot</strong> {formatLongDate(latest.ts)}
        </span>
        <span>
          <strong>Net worth</strong> {money.format(latest.networth)}
        </span>
        <span>
          <strong>Gross worth</strong> {money.format(latest.grossworth)}
        </span>
        <span>
          <strong>Assets</strong> {money.format(latest.assets)}
        </span>
        <span>
          <strong>Liabilities</strong> {money.format(latest.liabilities)}
        </span>
        <span>
          <strong>Stocks (CAD+USD)</strong> {money.format(latest.stocks)}
        </span>
      </div>
    </div>
  );
};

export default NetWorthGraph;
