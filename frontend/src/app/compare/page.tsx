"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { useQueries } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { DataStateError } from "@/components/DataStateError";
import { fetchCompanyMetrics, fetchCompanySnapshot, MetricResult } from "@/lib/api";
import { formatCompactCurrency } from "@/lib/format";

const COMPARE_METRIC_IDS = [
  "revenue_growth_yoy",
  "gross_margin",
  "operating_margin",
  "net_margin",
  "ebitda_margin",
  "current_ratio",
  "debt_to_equity",
  "roe_average_equity",
  "free_cash_flow",
  "working_capital",
  "interest_coverage",
  "diluted_eps_growth_yoy",
  "pe_ratio",
  "ev_to_ebitda",
];

function formatValue(m?: MetricResult): string {
  if (!m || m.value === null || m.status !== "ok") return "n/a";
  if (m.unit === "percent") return `${m.value.toFixed(2)}%`;
  if (m.unit === "multiple") return `${m.value.toFixed(2)}x`;
  if (m.unit === "ratio") return m.value.toFixed(2);
  return formatCompactCurrency(m.value, "USD");
}

function CompareContent() {
  const searchParams = useSearchParams();
  const initialTickers = (searchParams.get("tickers") || "")
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter((s) => /^[A-Z0-9.-]{1,10}$/.test(s));
  const [tickers, setTickers] = useState<string[]>(
    initialTickers.length > 0 ? initialTickers.slice(0, 5) : ["AAPL", "MSFT", "NVDA"]
  );
  const [input, setInput] = useState("");

  const snapshotQueries = useQueries({
    queries: tickers.map((t) => ({
      queryKey: ["company-snapshot", t],
      queryFn: () => fetchCompanySnapshot(t),
    })),
  });

  const metricQueries = useQueries({
    queries: tickers.map((t) => ({
      queryKey: ["company-metrics", t, "annual"],
      queryFn: () => fetchCompanyMetrics(t, "annual"),
    })),
  });

  const chartData = useMemo(() => {
    return tickers.map((t, idx) => {
      const metrics = metricQueries[idx]?.data?.metrics ?? [];
      const findVal = (id: string) => {
        const m = metrics.find((item) => item.metric_id === id);
        return m && m.value !== null && m.status === "ok" ? Number(m.value.toFixed(2)) : null;
      };
      const fcfRaw = findVal("free_cash_flow");
      return {
        ticker: t,
        gross_margin: findVal("gross_margin"),
        operating_margin: findVal("operating_margin"),
        net_margin: findVal("net_margin"),
        fcf_billions: fcfRaw !== null ? Number((fcfRaw / 1e9).toFixed(2)) : null,
      };
    });
  }, [tickers, metricQueries]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = input.trim().toUpperCase();
    if (!cleaned || tickers.includes(cleaned) || tickers.length >= 5) return;
    setTickers((prev) => [...prev, cleaned]);
    setInput("");
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <div className="font-mono text-[11px] uppercase tracking-wider text-text-muted">
            Side-by-Side Deterministic Comparison
          </div>
          <h1 className="font-serif text-3xl font-semibold tracking-tight text-text">
            Compare US Equities
          </h1>
          <p className="text-xs text-text-muted mt-1">
            Compare up to 5 US SEC-listed companies across 14 deterministic Python metrics and margin/FCF charts.
          </p>
        </div>

        <form onSubmit={handleAdd} className="flex items-center gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={tickers.length >= 5 ? "Max 5 tickers" : "Add US ticker (e.g. AMZN)"}
            disabled={tickers.length >= 5}
            aria-label="Add US ticker to comparison"
            className="px-3 py-1.5 text-xs font-mono bg-surface border border-border rounded disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={tickers.length >= 5 || !input.trim()}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded border border-border bg-accent-solid text-white disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add</span>
          </button>
        </form>
      </header>

      <div className="flex flex-wrap gap-2">
        {tickers.map((t, i) => (
          <div
            key={t}
            className="inline-flex items-center gap-2 px-2.5 py-1 text-xs font-mono rounded border border-border bg-surface"
          >
            <Link
              href={`/company/${encodeURIComponent(t)}`}
              className="text-accent hover:underline font-semibold"
            >
              {t}
            </Link>
            <span className="text-text-muted truncate max-w-[140px]">
              {snapshotQueries[i]?.data?.profile.name ?? ""}
            </span>
            {tickers.length > 1 && (
              <button
                type="button"
                onClick={() => setTickers((prev) => prev.filter((item) => item !== t))}
                aria-label={`Remove ${t} from comparison`}
                className="text-text-muted hover:text-loss"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        ))}
      </div>

      {snapshotQueries.some((q) => q.isError) && (
        <DataStateError
          error={snapshotQueries.find((q) => q.isError)?.error}
          onRetry={() => snapshotQueries.forEach((q) => q.refetch())}
        />
      )}

      {/* Recharts Comparison Visualizations */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="p-4 rounded border border-border bg-surface space-y-2">
          <div className="text-xs font-semibold">Profitability Margins Comparison (%)</div>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-hairline)" />
                <XAxis dataKey="ticker" tick={{ fontSize: 11, fill: "var(--text-muted)" }} />
                <YAxis tick={{ fontSize: 11, fill: "var(--text-muted)" }} unit="%" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-hairline)",
                    fontSize: "11px",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "11px" }} />
                <Bar dataKey="gross_margin" name="Gross Margin %" fill="#1d4ed8" radius={[2, 2, 0, 0]} />
                <Bar dataKey="operating_margin" name="Operating %" fill="#047857" radius={[2, 2, 0, 0]} />
                <Bar dataKey="net_margin" name="Net %" fill="#60a5fa" radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="p-4 rounded border border-border bg-surface space-y-2">
          <div className="text-xs font-semibold">Free Cash Flow Comparison ($ Billions USD)</div>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-hairline)" />
                <XAxis dataKey="ticker" tick={{ fontSize: 11, fill: "var(--text-muted)" }} />
                <YAxis tick={{ fontSize: 11, fill: "var(--text-muted)" }} unit="B" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-hairline)",
                    fontSize: "11px",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "11px" }} />
                <Bar dataKey="fcf_billions" name="Free Cash Flow ($B)" fill="#34d399" radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Aligned 14-Metric Matrix */}
      <div className="rounded border border-border bg-surface overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-surface-elevated border-b border-border text-[11px] font-mono uppercase text-text-muted">
            <tr>
              <th className="text-left px-4 py-2.5">Metric (Source: SEC XBRL)</th>
              {tickers.map((t, i) => (
                <th key={t} className="text-right px-4 py-2.5">
                  <div>{t}</div>
                  <div className="text-[10px] font-normal lowercase">
                    {metricQueries[i]?.data?.fiscal_period ?? ""}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {COMPARE_METRIC_IDS.map((metricId) => {
              const firstLabel =
                metricQueries
                  .map((q) => q.data?.metrics.find((m) => m.metric_id === metricId)?.label)
                  .find(Boolean) || metricId;

              return (
                <tr key={metricId} className="hover:bg-surface-elevated/40">
                  <td className="px-4 py-2.5 font-medium text-text">{firstLabel}</td>
                  {tickers.map((t, idx) => {
                    const q = metricQueries[idx];
                    const metric = q?.data?.metrics.find((m) => m.metric_id === metricId);
                    return (
                      <td
                        key={`${t}-${metricId}`}
                        className="px-4 py-2.5 text-right font-mono tabular-nums"
                      >
                        {q?.isLoading ? "..." : formatValue(metric)}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function ComparePage() {
  return (
    <Suspense
      fallback={<div className="h-64 rounded border border-border bg-surface animate-pulse" />}
    >
      <CompareContent />
    </Suspense>
  );
}
