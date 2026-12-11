"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, CalendarDays } from "lucide-react";
import { DataStateError } from "@/components/DataStateError";
import { fetchEarningsCalendar } from "@/lib/api";
import { formatCompactCurrency } from "@/lib/format";

export default function EarningsCalendarPage() {
  const [tickersInput, setTickersInput] = useState("AAPL,MSFT,NVDA");
  const [activeTickers, setActiveTickers] = useState<string[]>(["AAPL", "MSFT", "NVDA"]);

  const calendarQuery = useQuery({
    queryKey: ["earnings-calendar", activeTickers.join(",")],
    queryFn: () => fetchEarningsCalendar(activeTickers),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = tickersInput
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter((s) => /^[A-Z0-9.-]{1,10}$/.test(s))
      .slice(0, 6);
    if (cleaned.length > 0) setActiveTickers(cleaned);
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <div className="font-mono text-[11px] uppercase tracking-wider text-text-muted">
            US Quarterly & Annual Earnings Releases
          </div>
          <h1 className="font-serif text-3xl font-semibold tracking-tight text-text">
            Earnings Calendar & Surprises
          </h1>
          <p className="text-xs text-text-muted mt-1">
            Inspect US equity earnings actuals vs consensus estimates (when provider permitted) with deep links into each company workspace.
          </p>
        </div>

        <Link
          href="/calendar/economic"
          className="px-3 py-1.5 text-xs font-medium rounded border border-border bg-surface hover:bg-surface-elevated"
        >
          View Economic Calendar
        </Link>
      </header>

      <div className="p-4 rounded border border-border bg-surface flex flex-wrap items-center justify-between gap-3">
        <form onSubmit={handleSubmit} className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={tickersInput}
            onChange={(e) => setTickersInput(e.target.value)}
            placeholder="AAPL,MSFT,NVDA"
            aria-label="Filter earnings calendar by comma-separated US tickers"
            className="px-3 py-1.5 text-xs font-mono bg-bg border border-border rounded w-56"
          />
          <button
            type="submit"
            className="px-3 py-1.5 text-xs font-medium rounded border border-border bg-accent-solid text-white"
          >
            Update Calendar
          </button>
        </form>

        <div className="flex items-center gap-1.5 text-xs">
          {[
            ["AAPL,MSFT,NVDA", "Benchmarks"],
            ["AMZN,GOOGL,META", "Mega Cap"],
          ].map(([list, label]) => (
            <button
              key={label}
              type="button"
              onClick={() => {
                setTickersInput(list);
                setActiveTickers(list.split(","));
              }}
              className="px-2.5 py-1 font-mono rounded border border-border bg-bg text-text-muted hover:text-text"
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {calendarQuery.isLoading ? (
        <div className="h-44 rounded border border-border bg-surface animate-pulse" />
      ) : calendarQuery.isError ? (
        <DataStateError error={calendarQuery.error} onRetry={() => calendarQuery.refetch()} />
      ) : (
        <div className="space-y-4">
          {calendarQuery.data?.fmp_notice && (
            <div className="p-3 rounded border border-warn/40 bg-warn/10 text-xs text-warn">
              {calendarQuery.data.fmp_notice.provider}: {calendarQuery.data.fmp_notice.message}
            </div>
          )}

          <div className="rounded border border-border bg-surface overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-surface-elevated border-b border-border text-[11px] font-mono uppercase text-text-muted">
                <tr>
                  <th className="text-left px-4 py-2.5">Ticker</th>
                  <th className="text-left px-4 py-2.5">Date</th>
                  <th className="text-left px-4 py-2.5">Period</th>
                  <th className="text-right px-4 py-2.5">EPS Act / Est</th>
                  <th className="text-right px-4 py-2.5">Rev Act</th>
                  <th className="text-left px-4 py-2.5">Source</th>
                  <th className="text-right px-4 py-2.5">Deep Link</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(calendarQuery.data?.events ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-6 text-center text-text-muted">
                      <CalendarDays className="h-4 w-4 inline mr-1.5" />
                      No earnings events returned.
                    </td>
                  </tr>
                ) : (
                  (calendarQuery.data?.events ?? []).map((ev, idx) => (
                    <tr
                      key={`${ev.ticker}-${ev.date}-${idx}`}
                      className="hover:bg-surface-elevated/40"
                    >
                      <td className="px-4 py-2.5 font-mono font-semibold text-accent">
                        <Link href={`/company/${encodeURIComponent(ev.ticker)}?tab=earnings`}>
                          {ev.ticker}
                        </Link>
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums text-text-muted">
                        {ev.date}
                      </td>
                      <td className="px-4 py-2.5 font-mono">{ev.fiscal_period || "n/a"}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        {ev.eps_actual !== null ? `$${ev.eps_actual.toFixed(2)}` : "n/a"} /{" "}
                        {ev.eps_estimate !== null ? `$${ev.eps_estimate.toFixed(2)}` : "n/a"}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        {ev.revenue_actual !== null
                          ? formatCompactCurrency(ev.revenue_actual, "USD")
                          : "n/a"}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-text-muted">
                        {ev.source}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <Link
                          href={`/company/${encodeURIComponent(ev.ticker)}?tab=earnings`}
                          className="inline-flex items-center gap-1 text-accent hover:underline"
                        >
                          <span>Analyze</span>
                          <ArrowRight className="h-3 w-3" />
                        </Link>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
