"use client";

import Link from "next/link";
import { useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import {
  Activity,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Clock,
  Database,
  ExternalLink,
  Landmark,
  Newspaper,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { DataStateError } from "@/components/DataStateError";
import {
  fetchCompanyMetrics,
  fetchCompanySnapshot,
  fetchMarketOverview,
  fetchMarketStatus,
} from "@/lib/api";
import { formatCompactCurrency, formatIsoShort } from "@/lib/format";

const BENCHMARK_TICKERS = ["AAPL", "MSFT", "NVDA"] as const;

export default function MarketsPage() {
  const [newsFilter, setNewsFilter] = useState<"all" | "sec" | "market">("all");
  const marketQuery = useQuery({
    queryKey: ["market-status"],
    queryFn: fetchMarketStatus,
  });

  const overviewQuery = useQuery({
    queryKey: ["market-overview"],
    queryFn: fetchMarketOverview,
  });

  const snapshotQueries = useQueries({
    queries: BENCHMARK_TICKERS.map((ticker) => ({
      queryKey: ["company-snapshot", ticker],
      queryFn: () => fetchCompanySnapshot(ticker),
    })),
  });

  const metricQueries = useQueries({
    queries: BENCHMARK_TICKERS.map((ticker) => ({
      queryKey: ["company-metrics", ticker, "annual"],
      queryFn: () => fetchCompanyMetrics(ticker, "annual"),
    })),
  });

  const overview = overviewQuery.data;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <div className="font-mono text-[11px] uppercase tracking-wider text-text-muted">
            US Equities, Sector Flows, Macro & Regulatory Events
          </div>
          <h1 className="font-serif text-3xl font-semibold tracking-tight text-text">
            Market Overview
          </h1>
          <p className="text-xs text-text-muted mt-1">
            Live US exchange clock, index & sector telemetry, FRED macro strip, and SEC EDGAR 8-K regulatory disclosures.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {marketQuery.data && (
            <div className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-mono rounded border border-border bg-surface">
              <Clock className="h-3.5 w-3.5 text-accent" />
              <span>US {marketQuery.data.session}</span>
              <span className="text-text-muted">{marketQuery.data.eastern_time}</span>
            </div>
          )}
          <Link
            href="/screener"
            className="px-3 py-1.5 text-xs font-medium rounded border border-border bg-surface hover:bg-surface-elevated"
          >
            Screener
          </Link>
          <Link
            href="/watchlists"
            className="px-3 py-1.5 text-xs font-medium rounded border border-border bg-accent-solid text-white"
          >
            Watchlists
          </Link>
        </div>
      </header>

      {overviewQuery.isError && (
        <DataStateError
          title="Market Overview Error"
          error={overviewQuery.error}
          onRetry={() => overviewQuery.refetch()}
        />
      )}

      {/* Indices & FRED Macro Strip */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Major Indices */}
        <div className="p-4 rounded border border-border bg-surface space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold">
              <Activity className="h-4 w-4 text-accent" />
              <span>Major US Equity ETFs (SPY, QQQ, DIA, IWM)</span>
            </div>
            {overview && (
              <span className="font-mono text-[10px] text-text-muted">
                {formatIsoShort(overview.as_of)}
              </span>
            )}
          </div>

          {overviewQuery.isLoading ? (
            <div className="h-20 rounded bg-surface-elevated animate-pulse" />
          ) : overview && overview.indices.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {overview.indices.map((idx) => {
                const pos = (idx.delta_pct ?? 0) >= 0;
                return (
                  <Link
                    key={idx.id}
                    href={idx.href}
                    className="p-2.5 rounded border border-border bg-bg hover:border-accent space-y-1"
                  >
                    <div className="flex items-center justify-between font-mono text-[11px]">
                      <span className="font-semibold text-accent">{idx.symbol}</span>
                      <span className="text-[10px] text-text-muted">
                        {idx.is_delayed ? "Delayed" : "Live"}
                      </span>
                    </div>
                    <div className="font-mono text-sm font-semibold tabular-nums">
                      ${idx.value?.toFixed(2) ?? "n/a"}
                    </div>
                    {idx.delta_pct !== null && (
                      <div
                        className={`inline-flex items-center gap-0.5 font-mono text-[11px] tabular-nums ${
                          pos ? "text-gain" : "text-loss"
                        }`}
                      >
                        {pos ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
                        <span>
                          {pos ? "+" : ""}
                          {idx.delta_pct.toFixed(2)}%
                        </span>
                      </div>
                    )}
                  </Link>
                );
              })}
            </div>
          ) : (
            <div className="p-3 rounded border border-warn/40 bg-warn/10 text-xs text-warn flex flex-wrap items-center justify-between gap-2">
              <span>{overview?.fmp_notice?.message || "Indices unavailable."}</span>
              <Link href="/providers" className="underline font-medium">
                Provider Status
              </Link>
            </div>
          )}
        </div>

        {/* FRED Macro Strip */}
        <div className="p-4 rounded border border-border bg-surface space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold">
              <Landmark className="h-4 w-4 text-accent" />
              <span>FRED Macro Strip (Federal Reserve Data)</span>
            </div>
            <Link href="/calendar/economic" className="text-[11px] text-accent hover:underline">
              Economic Calendar
            </Link>
          </div>

          {overviewQuery.isLoading ? (
            <div className="h-20 rounded bg-surface-elevated animate-pulse" />
          ) : overview && overview.macro_indicators.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {overview.macro_indicators.map((m) => (
                <div
                  key={m.series_id}
                  className="p-2.5 rounded border border-border bg-bg space-y-1 text-xs"
                >
                  <div className="font-mono text-[10px] text-text-muted truncate" title={m.label}>
                    {m.series_id} | {m.observation_date || "latest"}
                  </div>
                  <div className="font-medium text-text truncate">{m.label}</div>
                  <div className="font-mono font-semibold tabular-nums">
                    {m.value !== null ? `${m.value.toFixed(2)} ${m.unit}` : "n/a"}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="p-3 rounded border border-warn/40 bg-warn/10 text-xs text-warn flex flex-wrap items-center justify-between gap-2">
              <span>{overview?.fred_notice?.message || "FRED macro data unavailable."}</span>
              <Link href="/providers" className="underline font-medium">
                Provider Status
              </Link>
            </div>
          )}
        </div>
      </section>

      {/* Sector Heatmap & Top Movers */}
      <section className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <div className="xl:col-span-2 p-4 rounded border border-border bg-surface space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold">
              <BarChart3 className="h-4 w-4 text-accent" />
              <span>US Sector Performance Heatmap</span>
            </div>
            <span className="font-mono text-[10px] text-text-muted">Source: FMP Sector Feed</span>
          </div>

          {overviewQuery.isLoading ? (
            <div className="h-36 rounded bg-surface-elevated animate-pulse" />
          ) : overview && overview.sectors.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
              {overview.sectors.map((sec) => {
                const delta = sec.delta_pct ?? 0;
                const pos = delta >= 0;
                return (
                  <div
                    key={sec.id}
                    className={`p-3 rounded border space-y-1 ${
                      pos
                        ? "border-gain/40 bg-gain/10"
                        : "border-loss/40 bg-loss/10"
                    }`}
                  >
                    <div className="text-[11px] font-medium text-text truncate">{sec.label}</div>
                    <div
                      className={`inline-flex items-center gap-1 font-mono text-sm font-semibold tabular-nums ${
                        pos ? "text-gain" : "text-loss"
                      }`}
                    >
                      {pos ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
                      <span>
                        {pos ? "+" : ""}
                        {delta.toFixed(2)}%
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="p-4 rounded border border-border bg-bg text-xs text-text-muted space-y-1">
              <div className="font-semibold text-warn">Sector Heatmap Unavailable</div>
              <p>{overview?.fmp_notice?.message}</p>
            </div>
          )}
        </div>

        {/* Top Movers */}
        <div className="p-4 rounded border border-border bg-surface space-y-3">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className="flex items-center gap-1.5">
              <TrendingUp className="h-4 w-4 text-gain" />
              <span>Top Gainers & Losers</span>
            </span>
            <TrendingDown className="h-4 w-4 text-loss" />
          </div>

          {overviewQuery.isLoading ? (
            <div className="h-36 rounded bg-surface-elevated animate-pulse" />
          ) : overview && (overview.gainers.length > 0 || overview.losers.length > 0) ? (
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="space-y-1.5">
                <div className="font-mono text-[10px] uppercase text-gain">Gainers</div>
                {overview.gainers.slice(0, 5).map((g) => (
                  <Link
                    key={g.symbol}
                    href={`/company/${encodeURIComponent(g.symbol)}`}
                    className="flex items-center justify-between px-2 py-1 rounded border border-border bg-bg hover:border-gain font-mono text-[11px]"
                  >
                    <span className="font-semibold">{g.symbol}</span>
                    <span className="text-gain tabular-nums">
                      +{g.changes_percentage?.toFixed(2) ?? "0.00"}%
                    </span>
                  </Link>
                ))}
              </div>
              <div className="space-y-1.5">
                <div className="font-mono text-[10px] uppercase text-loss">Losers</div>
                {overview.losers.slice(0, 5).map((l) => (
                  <Link
                    key={l.symbol}
                    href={`/company/${encodeURIComponent(l.symbol)}`}
                    className="flex items-center justify-between px-2 py-1 rounded border border-border bg-bg hover:border-loss font-mono text-[11px]"
                  >
                    <span className="font-semibold">{l.symbol}</span>
                    <span className="text-loss tabular-nums">
                      {l.changes_percentage?.toFixed(2) ?? "0.00"}%
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          ) : (
            <div className="p-4 rounded border border-border bg-bg text-xs text-text-muted space-y-1">
              <div className="font-semibold text-warn">Market Movers Unavailable</div>
              <p>{overview?.fmp_notice?.message}</p>
            </div>
          )}
        </div>
      </section>

      {/* Live Regulatory & Market News Feed */}
      <section
        data-testid="market-news-feed"
        className="p-4 rounded border border-border bg-surface space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <Newspaper className="h-4 w-4 text-accent" />
            <span>Live Regulatory Disclosures (SEC 8-K / 10-Q) & Market News</span>
          </div>
          <div className="flex items-center gap-1 text-[11px] font-mono">
            {(
              [
                ["all", "All"],
                ["sec", "SEC Filings"],
                ["market", "Market News"],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setNewsFilter(k)}
                className={`px-2 py-0.5 rounded border ${
                  newsFilter === k
                    ? "border-accent bg-accent/15 text-accent font-semibold"
                    : "border-border bg-bg text-text-muted hover:text-text"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        {overviewQuery.isLoading ? (
          <div className="h-28 rounded bg-surface-elevated animate-pulse" />
        ) : overview && overview.news.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {overview.news
              .filter((item) => {
                if (newsFilter === "sec") return item.source === "sec_edgar_filings";
                if (newsFilter === "market") return item.source !== "sec_edgar_filings";
                return true;
              })
              .slice(0, 10)
              .map((item) => (
              <a
                key={item.id}
                href={item.url}
                target="_blank"
                rel="noreferrer"
                className="p-3 rounded border border-border bg-bg hover:border-accent transition-colors flex flex-col justify-between gap-2 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-text-muted">
                    <span className="text-accent font-semibold">
                      {item.ticker || "US MARKET"} | {item.source}
                    </span>
                    <span>{item.published_at}</span>
                  </div>
                  <div className="font-medium text-text leading-snug">{item.title}</div>
                </div>
                <div className="inline-flex items-center gap-1 text-[11px] font-mono text-accent">
                  <span>Inspect Primary Filing / Article</span>
                  <ExternalLink className="h-3 w-3" />
                </div>
              </a>
            ))}
          </div>
        ) : (
          <div className="text-xs text-text-muted">No live regulatory or news disclosures returned.</div>
        )}
      </section>

      {/* Live SEC EDGAR Benchmark Coverage Grid */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-accent" />
            <h2 className="font-serif text-xl font-semibold">
              Live US Equity Benchmarks (SEC EDGAR XBRL)
            </h2>
          </div>
          <span className="text-[11px] font-mono text-text-muted">
            Deterministic Python ratios over latest Form 10-K / 10-Q facts
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {BENCHMARK_TICKERS.map((ticker, idx) => {
            const snap = snapshotQueries[idx];
            const met = metricQueries[idx];

            return (
              <article
                key={ticker}
                className="p-4 rounded border border-border bg-surface flex flex-col justify-between space-y-4"
              >
                {snap.isLoading ? (
                  <div className="h-32 rounded bg-surface-elevated animate-pulse" />
                ) : snap.isError ? (
                  <DataStateError
                    title={`${ticker} Snapshot Error`}
                    error={snap.error}
                    onRetry={() => snap.refetch()}
                  />
                ) : snap.data ? (
                  <>
                    <div className="space-y-1 border-b border-border pb-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-sm font-semibold text-accent">
                          {snap.data.ticker}
                        </span>
                        <span className="font-mono text-[10px] text-text-muted">
                          CIK {snap.data.profile.cik}
                        </span>
                      </div>
                      <h3 className="font-medium text-sm text-text truncate">
                        {snap.data.profile.name}
                      </h3>
                      <div className="text-[11px] text-text-muted truncate">
                        {snap.data.profile.sic_description || "US SEC Registrant"}
                      </div>
                    </div>

                    <div className="space-y-1.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-text-muted">Quote</span>
                        <span className="font-mono tabular-nums">
                          {snap.data.quote
                            ? `$${snap.data.quote.price.toFixed(2)} (${
                                snap.data.quote.provenance.is_delayed ? "Delayed" : "Real-time"
                              })`
                            : "No quote key"}
                        </span>
                      </div>

                      {met.isLoading ? (
                        <div className="h-12 rounded bg-surface-elevated animate-pulse" />
                      ) : met.isError ? (
                        <DataStateError error={met.error} onRetry={() => met.refetch()} />
                      ) : (
                        met.data?.metrics
                          .filter((m) =>
                            ["gross_margin", "operating_margin", "free_cash_flow"].includes(
                              m.metric_id
                            )
                          )
                          .map((m) => (
                            <div key={m.metric_id} className="flex items-center justify-between">
                              <span className="text-text-muted">{m.label}</span>
                              <span className="font-mono tabular-nums">
                                {m.value === null
                                  ? "n/a"
                                  : m.unit === "percent"
                                  ? `${m.value.toFixed(2)}%`
                                  : formatCompactCurrency(m.value, "USD")}
                              </span>
                            </div>
                          ))
                      )}
                    </div>

                    <div className="pt-3 border-t border-border flex items-center justify-between text-[11px]">
                      <span className="font-mono text-text-muted">
                        As of {formatIsoShort(snap.data.as_of)}
                      </span>
                      <Link
                        href={`/company/${encodeURIComponent(ticker)}`}
                        className="inline-flex items-center gap-1 text-accent font-medium hover:underline"
                      >
                        <span>Workspace</span>
                        <ArrowRight className="h-3 w-3" />
                      </Link>
                    </div>
                  </>
                ) : null}
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
