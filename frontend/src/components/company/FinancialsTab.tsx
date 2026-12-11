"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { DataStateError } from "@/components/DataStateError";
import { fetchStatementsAnalysis } from "@/lib/api";
import { formatCompactCurrency, formatIsoShort, formatSignedDelta } from "@/lib/format";

export function FinancialsTab({ ticker }: { ticker: string }) {
  const [statementType, setStatementType] = useState<
    "income_statement" | "balance_sheet" | "cash_flow"
  >("income_statement");
  const [periodType, setPeriodType] = useState<"annual" | "quarterly">("annual");

  const query = useQuery({
    queryKey: ["statements-analysis", ticker, statementType, periodType],
    queryFn: () => fetchStatementsAnalysis(ticker, statementType, periodType),
  });

  const statements = query.data?.statements ?? [];
  const trendData = (query.data?.trend_series ?? []).map((p) => ({
    ...p,
    revenue_b: p.revenue !== null ? Number((p.revenue / 1e9).toFixed(2)) : null,
    net_income_b: p.net_income !== null ? Number((p.net_income / 1e9).toFixed(2)) : null,
  }));

  const lineKeys =
    statements.length > 0
      ? statements[0].items.map((item) => ({ key: item.key, label: item.label }))
      : [];

  return (
    <div className="space-y-5">
      {/* Controls */}
      <div className="bg-surface border border-border rounded p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ["income_statement", "Income Statement"],
              ["balance_sheet", "Balance Sheet"],
              ["cash_flow", "Cash Flow"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setStatementType(id)}
              className={`px-3 py-1.5 text-xs font-medium rounded border transition-colors ${
                statementType === id
                  ? "border-accent text-accent bg-accent/10"
                  : "border-border bg-bg text-text-muted hover:text-text"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1">
            {(["annual", "quarterly"] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPeriodType(p)}
                className={`px-2.5 py-1.5 text-xs font-mono rounded border capitalize transition-colors ${
                  periodType === p
                    ? "border-accent text-accent bg-accent/10"
                    : "border-border bg-bg text-text-muted hover:text-text"
                }`}
              >
                {p}
              </button>
            ))}
          </div>
          {query.data && (
            <span className="hidden sm:inline text-[11px] font-mono text-text-muted tabular-nums">
              SEC XBRL | as of {formatIsoShort(query.data.as_of)}
            </span>
          )}
        </div>
      </div>

      {/* Purposeful Trend Charts */}
      {trendData.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-surface border border-border rounded p-4 space-y-2">
            <div className="text-xs font-semibold">Revenue & Net Income ($B)</div>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={trendData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border-hairline)" />
                  <XAxis dataKey="period_label" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: "11px" }} />
                  <Bar dataKey="revenue_b" name="Revenue ($B)" fill="#3b82f6" radius={[2, 2, 0, 0]} />
                  <Bar dataKey="net_income_b" name="Net Income ($B)" fill="#10b981" radius={[2, 2, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-surface border border-border rounded p-4 space-y-2">
            <div className="text-xs font-semibold">Profitability Margin Trends (%)</div>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trendData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border-hairline)" />
                  <XAxis dataKey="period_label" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} unit="%" />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: "11px" }} />
                  <Line type="monotone" dataKey="gross_margin_pct" name="Gross %" stroke="#3b82f6" dot={false} />
                  <Line type="monotone" dataKey="operating_margin_pct" name="Operating %" stroke="#10b981" dot={false} />
                  <Line type="monotone" dataKey="net_margin_pct" name="Net %" stroke="#f59e0b" dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* Statement Table */}
      <div className="bg-surface border border-border rounded overflow-hidden">
        {query.isLoading ? (
          <div className="p-4 space-y-2">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-8 rounded bg-surface-elevated animate-pulse" />
            ))}
          </div>
        ) : query.isError ? (
          <div className="p-4">
            <DataStateError
              title="Financial Statements"
              error={query.error}
              onRetry={() => query.refetch()}
            />
          </div>
        ) : statements.length === 0 ? (
          <div className="p-6 text-xs text-text-muted">
            No {periodType} {statementType.replace("_", " ")} XBRL facts available for {ticker}.
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[520px]">
            <table className="w-full text-xs border-collapse">
              <thead className="sticky top-0 z-10 bg-surface-elevated border-b border-border">
                <tr>
                  <th className="py-2.5 px-4 text-left font-medium text-text-muted min-w-[220px]">
                    Line Item (Source: SEC XBRL)
                  </th>
                  {statements.map((stmt) => (
                    <th
                      key={stmt.period_end}
                      className="py-2.5 px-3 text-right font-mono font-medium text-text-muted whitespace-nowrap"
                    >
                      <div>
                        {stmt.fiscal_year} {stmt.fiscal_period}
                      </div>
                      <div className="text-[10px] font-normal">
                        {stmt.period_end}
                        {stmt.is_amended ? " (A)" : ""}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {lineKeys.map((row) => (
                  <tr
                    key={row.key}
                    className="border-b border-border last:border-b-0 hover:bg-surface-elevated/40"
                  >
                    <td className="py-2 px-4 font-medium">{row.label}</td>
                    {statements.map((stmt) => {
                      const item = stmt.items.find((i) => i.key === row.key);
                      const val = item?.value ?? null;
                      const isShareOrEps =
                        row.key.includes("eps") || row.key.includes("shares");
                      const formatted =
                        val === null
                          ? "n/a"
                          : row.key.includes("eps")
                            ? `$${val.toFixed(2)}`
                            : row.key.includes("shares")
                              ? `${(val / 1e6).toFixed(1)}M`
                              : formatCompactCurrency(val, item?.currency || stmt.currency);

                      return (
                        <td
                          key={`${stmt.period_end}-${row.key}`}
                          title={
                            item?.concept
                              ? `${item.concept} | filed ${item.filed_date || "n/a"} | acc ${item.accession_number || "n/a"}`
                              : undefined
                          }
                          className={`py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                            isShareOrEps ? "text-text-muted" : ""
                          }`}
                        >
                          {formatted}
                        </td>
                      );
                    })}
                  </tr>
                ))}

                {/* Computed Growth & Margin Rows */}
                {statementType === "income_statement" && query.data?.trend_series && (
                  <>
                    <tr className="bg-surface-elevated/60 border-t border-border">
                      <td className="py-2 px-4 font-medium text-text-muted">
                        Revenue Growth ({periodType === "annual" ? "YoY" : "Period"})
                      </td>
                      {statements.map((stmt) => {
                        const tp = query.data!.trend_series.find(
                          (t) => t.period_end === stmt.period_end
                        );
                        const v = tp?.revenue_growth_pct ?? null;
                        return (
                          <td
                            key={`revg-${stmt.period_end}`}
                            className={`py-2 px-3 text-right font-mono tabular-nums ${
                              v === null ? "text-text-muted" : v >= 0 ? "text-gain" : "text-loss"
                            }`}
                          >
                            {v !== null ? formatSignedDelta(v, "%") : "n/a"}
                          </td>
                        );
                      })}
                    </tr>
                    <tr className="bg-surface-elevated/40">
                      <td className="py-2 px-4 font-medium text-text-muted">Gross Margin %</td>
                      {statements.map((stmt) => {
                        const tp = query.data!.trend_series.find(
                          (t) => t.period_end === stmt.period_end
                        );
                        const v = tp?.gross_margin_pct ?? null;
                        return (
                          <td
                            key={`gm-${stmt.period_end}`}
                            className="py-2 px-3 text-right font-mono tabular-nums"
                          >
                            {v !== null ? `${v.toFixed(2)}%` : "n/a"}
                          </td>
                        );
                      })}
                    </tr>
                    <tr className="bg-surface-elevated/40">
                      <td className="py-2 px-4 font-medium text-text-muted">Operating Margin %</td>
                      {statements.map((stmt) => {
                        const tp = query.data!.trend_series.find(
                          (t) => t.period_end === stmt.period_end
                        );
                        const v = tp?.operating_margin_pct ?? null;
                        return (
                          <td
                            key={`om-${stmt.period_end}`}
                            className="py-2 px-3 text-right font-mono tabular-nums"
                          >
                            {v !== null ? `${v.toFixed(2)}%` : "n/a"}
                          </td>
                        );
                      })}
                    </tr>
                    <tr className="bg-surface-elevated/40">
                      <td className="py-2 px-4 font-medium text-text-muted">Net Margin %</td>
                      {statements.map((stmt) => {
                        const tp = query.data!.trend_series.find(
                          (t) => t.period_end === stmt.period_end
                        );
                        const v = tp?.net_margin_pct ?? null;
                        return (
                          <td
                            key={`nm-${stmt.period_end}`}
                            className="py-2 px-3 text-right font-mono tabular-nums"
                          >
                            {v !== null ? `${v.toFixed(2)}%` : "n/a"}
                          </td>
                        );
                      })}
                    </tr>
                  </>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
