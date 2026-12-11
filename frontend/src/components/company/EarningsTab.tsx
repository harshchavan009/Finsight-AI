"use client";

import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ExternalLink } from "lucide-react";
import { DataStateError } from "@/components/DataStateError";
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
import { fetchEarningsIntelligence } from "@/lib/api";
import { formatCompactCurrency, formatIsoShort, formatSignedDelta } from "@/lib/format";

export function EarningsTab({ ticker }: { ticker: string }) {
  const query = useQuery({
    queryKey: ["earnings-intelligence", ticker],
    queryFn: () => fetchEarningsIntelligence(ticker),
  });

  if (query.isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-60 rounded bg-surface border border-border animate-pulse" />
        <div className="h-60 rounded bg-surface border border-border animate-pulse" />
      </div>
    );
  }

  if (query.isError) {
    return (
      <DataStateError
        title="Earnings Intelligence"
        error={query.error}
        onRetry={() => query.refetch()}
      />
    );
  }

  const data = query.data!;
  const chartData = [...data.comparisons]
    .reverse()
    .map((c) => ({
      period: c.fiscal_period,
      eps_actual: c.eps_actual,
      eps_estimate: c.eps_estimate,
      rev_actual_b: c.revenue_actual !== null ? Number((c.revenue_actual / 1e9).toFixed(2)) : null,
      rev_estimate_b:
        c.revenue_estimate !== null ? Number((c.revenue_estimate / 1e9).toFixed(2)) : null,
    }));

  return (
    <div className="space-y-5">
      {data.notice && (
        <div className="p-3 rounded border border-warn/40 bg-warn/10 text-xs text-warn flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{data.notice.message}</span>
        </div>
      )}

      {/* Charts */}
      {chartData.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-surface border border-border rounded p-4 space-y-2">
            <div className="text-xs font-semibold">Quarterly Diluted EPS (Actual vs Estimate)</div>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border-hairline)" />
                  <XAxis dataKey="period" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: "11px" }} />
                  <Bar dataKey="eps_actual" name="EPS Actual ($)" fill="#3b82f6" radius={[2, 2, 0, 0]} />
                  <Bar dataKey="eps_estimate" name="EPS Estimate ($)" fill="#94a3b8" radius={[2, 2, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-surface border border-border rounded p-4 space-y-2">
            <div className="text-xs font-semibold">Quarterly Revenue ($B Actual vs Estimate)</div>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border-hairline)" />
                  <XAxis dataKey="period" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: "11px" }} />
                  <Bar dataKey="rev_actual_b" name="Rev Actual ($B)" fill="#10b981" radius={[2, 2, 0, 0]} />
                  <Bar dataKey="rev_estimate_b" name="Rev Estimate ($B)" fill="#94a3b8" radius={[2, 2, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* Earnings Comparison Table */}
      <section className="bg-surface border border-border rounded overflow-hidden">
        <div className="px-4 py-2.5 border-b border-border flex items-center justify-between">
          <span className="text-xs font-semibold">
            Earnings Comparison (Actual vs Estimate, QoQ & YoY)
          </span>
          <span className="text-[11px] font-mono text-text-muted tabular-nums">
            as of {formatIsoShort(data.as_of)}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead className="bg-surface-elevated border-b border-border text-text-muted">
              <tr>
                <th className="py-2 px-3 text-left font-medium">Fiscal Period</th>
                <th className="py-2 px-3 text-left font-medium">Period End</th>
                <th className="py-2 px-3 text-right font-medium">Rev Actual</th>
                <th className="py-2 px-3 text-right font-medium">Rev Est</th>
                <th className="py-2 px-3 text-right font-medium">Rev QoQ</th>
                <th className="py-2 px-3 text-right font-medium">Rev YoY</th>
                <th className="py-2 px-3 text-right font-medium">EPS Actual</th>
                <th className="py-2 px-3 text-right font-medium">EPS Est</th>
                <th className="py-2 px-3 text-right font-medium">EPS QoQ</th>
                <th className="py-2 px-3 text-right font-medium">EPS YoY</th>
              </tr>
            </thead>
            <tbody>
              {data.comparisons.map((row) => (
                <tr key={row.period_end} className="border-b border-border last:border-b-0">
                  <td className="py-2 px-3 font-mono font-medium">{row.fiscal_period}</td>
                  <td className="py-2 px-3 font-mono tabular-nums text-text-muted">
                    {row.period_end}
                  </td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums">
                    {formatCompactCurrency(row.revenue_actual)}
                  </td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums text-text-muted">
                    {formatCompactCurrency(row.revenue_estimate)}
                  </td>
                  <td
                    className={`py-2 px-3 text-right font-mono tabular-nums ${
                      row.revenue_qoq_pct === null
                        ? "text-text-muted"
                        : row.revenue_qoq_pct >= 0
                          ? "text-gain"
                          : "text-loss"
                    }`}
                  >
                    {formatSignedDelta(row.revenue_qoq_pct, "%")}
                  </td>
                  <td
                    className={`py-2 px-3 text-right font-mono tabular-nums ${
                      row.revenue_yoy_pct === null
                        ? "text-text-muted"
                        : row.revenue_yoy_pct >= 0
                          ? "text-gain"
                          : "text-loss"
                    }`}
                  >
                    {formatSignedDelta(row.revenue_yoy_pct, "%")}
                  </td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums">
                    {row.eps_actual !== null ? `$${row.eps_actual.toFixed(2)}` : "n/a"}
                  </td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums text-text-muted">
                    {row.eps_estimate !== null ? `$${row.eps_estimate.toFixed(2)}` : "n/a"}
                  </td>
                  <td
                    className={`py-2 px-3 text-right font-mono tabular-nums ${
                      row.eps_qoq_pct === null
                        ? "text-text-muted"
                        : row.eps_qoq_pct >= 0
                          ? "text-gain"
                          : "text-loss"
                    }`}
                  >
                    {formatSignedDelta(row.eps_qoq_pct, "%")}
                  </td>
                  <td
                    className={`py-2 px-3 text-right font-mono tabular-nums ${
                      row.eps_yoy_pct === null
                        ? "text-text-muted"
                        : row.eps_yoy_pct >= 0
                          ? "text-gain"
                          : "text-loss"
                    }`}
                  >
                    {formatSignedDelta(row.eps_yoy_pct, "%")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Guidance Highlights */}
      <section className="bg-surface border border-border rounded p-4 space-y-3">
        <div className="text-xs font-semibold">Extracted Guidance & Outlook Signals</div>
        {data.guidance_highlights.length === 0 ? (
          <div className="text-xs text-text-muted">
            No explicit forward guidance statements were extracted from the latest release.
          </div>
        ) : (
          <div className="space-y-2">
            {data.guidance_highlights.map((g, i) => (
              <div key={i} className="p-3 rounded border border-border bg-bg text-xs space-y-1">
                <p className="leading-relaxed">{g.text}</p>
                <div className="flex items-center justify-between text-[11px] font-mono text-text-muted">
                  <span>Source: {g.source_label}</span>
                  {g.source_url && (
                    <a
                      href={g.source_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-accent hover:underline"
                    >
                      <span>Source Document</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
