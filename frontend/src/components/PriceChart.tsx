"use client";

import { useEffect, useRef } from "react";
import {
  AreaSeries,
  ColorType,
  createChart,
  createSeriesMarkers,
  Time,
} from "lightweight-charts";
import { AlertTriangle } from "lucide-react";
import { EarningsEvent, PriceBar, ProviderNotice } from "@/lib/api";
import { useTheme } from "./ThemeProvider";

export function PriceChart({
  ticker,
  bars,
  earnings,
  notice,
  source,
  range,
  onRangeChange,
  isLoading,
}: {
  ticker: string;
  bars: PriceBar[];
  earnings: EarningsEvent[];
  notice: ProviderNotice | null;
  source: string | null;
  range: "1M" | "3M" | "6M" | "1Y" | "5Y";
  onRangeChange: (r: "1M" | "3M" | "6M" | "1Y" | "5Y") => void;
  isLoading: boolean;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const { theme } = useTheme();

  useEffect(() => {
    if (!containerRef.current || bars.length === 0) return;

    const isDark = theme === "dark";
    const chart = createChart(containerRef.current, {
      height: 280,
      layout: {
        background: {
          type: ColorType.Solid,
          color: isDark ? "#111317" : "#ffffff",
        },
        textColor: isDark ? "#94a3b8" : "#475569",
        fontFamily: "var(--font-mono), monospace",
      },
      grid: {
        vertLines: { color: isDark ? "#1e222a" : "#e2e8f0" },
        horzLines: { color: isDark ? "#1e222a" : "#e2e8f0" },
      },
      rightPriceScale: {
        borderColor: isDark ? "#232832" : "#e2e8f0",
      },
      timeScale: {
        borderColor: isDark ? "#232832" : "#e2e8f0",
      },
    });

    const series = chart.addSeries(AreaSeries, {
      lineColor: "#3b82f6",
      topColor: "rgba(59, 130, 246, 0.25)",
      bottomColor: "rgba(59, 130, 246, 0.02)",
      lineWidth: 2,
    });

    const data = bars.map((b) => ({
      time: b.timestamp.slice(0, 10) as Time,
      value: b.close,
    }));
    series.setData(data);

    const barDates = new Set(data.map((d) => String(d.time)));
    const markers = earnings
      .filter((e) => e.report_date && barDates.has(e.report_date.slice(0, 10)))
      .slice(0, 12)
      .map((e) => ({
        time: e.report_date!.slice(0, 10) as Time,
        position: "aboveBar" as const,
        color: "#f59e0b",
        shape: "circle" as const,
        text: "E",
      }));

    if (markers.length > 0) {
      createSeriesMarkers(series, markers);
    }

    chart.timeScale().fitContent();

    const handleResize = () => {
      if (containerRef.current) {
        chart.applyOptions({ width: containerRef.current.clientWidth });
      }
    };
    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
      chart.remove();
    };
  }, [bars, earnings, theme]);

  return (
    <div className="bg-surface border border-border rounded overflow-hidden">
      <div className="px-4 py-2.5 border-b border-border flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs">
          <span className="font-semibold">{ticker} Price History</span>
          {source && (
            <span className="px-1.5 py-0.5 text-[10px] font-mono rounded border border-border bg-bg text-text-muted">
              source: {source}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          {(["1M", "3M", "6M", "1Y", "5Y"] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => onRangeChange(r)}
              className={`px-2 py-1 text-[11px] font-mono rounded border transition-colors ${
                range === r
                  ? "border-accent text-accent bg-accent/10"
                  : "border-border bg-bg text-text-muted hover:text-text"
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <div className="h-[280px] bg-surface-elevated animate-pulse" />
      ) : bars.length === 0 ? (
        <div className="h-[280px] p-6 flex flex-col items-center justify-center text-center gap-2">
          <AlertTriangle className="h-5 w-5 text-warn" />
          <div className="text-xs font-semibold">Historical Price Series Unavailable</div>
          <p className="text-xs text-text-muted max-w-md">
            {notice?.message ||
              "No market price provider returned historical bars for this ticker."}
          </p>
          <div className="text-[11px] font-mono text-text-muted">
            Configure FMP_API_KEY or ALPHA_VANTAGE_API_KEY to enable price charts with earnings markers.
          </div>
        </div>
      ) : (
        <div ref={containerRef} className="w-full h-[280px]" />
      )}
    </div>
  );
}
