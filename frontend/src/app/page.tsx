"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Database,
  FileSearch,
  Scale,
  Search,
  Server,
  ShieldCheck,
} from "lucide-react";
import {
  fetchCompanyMetrics,
  fetchCompanySnapshot,
  fetchProviderStatus,
  MetricResult,
  searchTickers,
} from "@/lib/api";
import { formatCompactCurrency } from "@/lib/format";

function formatMetricValue(m: MetricResult): string {
  if (m.value === null || m.status !== "ok") return "n/a";
  if (m.unit === "percent") return `${m.value.toFixed(2)}%`;
  if (m.unit === "multiple") return `${m.value.toFixed(2)}x`;
  if (m.unit === "ratio") return m.value.toFixed(2);
  return formatCompactCurrency(m.value, "USD");
}

export default function HomePage() {
  const [searchInput, setSearchInput] = useState("AAPL");
  const [selectedTicker, setSelectedTicker] = useState("AAPL");

  const providersQuery = useQuery({
    queryKey: ["providers-status"],
    queryFn: fetchProviderStatus,
  });

  const searchQuery = useQuery({
    queryKey: ["ticker-search", searchInput],
    queryFn: () => searchTickers(searchInput),
    enabled: searchInput.trim().length > 0,
  });

  const snapshotQuery = useQuery({
    queryKey: ["company-snapshot", selectedTicker],
    queryFn: () => fetchCompanySnapshot(selectedTicker),
    enabled: selectedTicker.trim().length > 0,
  });

  const metricsQuery = useQuery({
    queryKey: ["company-metrics", selectedTicker],
    queryFn: () => fetchCompanyMetrics(selectedTicker, "annual"),
    enabled: selectedTicker.trim().length > 0 && snapshotQuery.isSuccess,
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = searchInput.trim().toUpperCase();
    if (cleaned) setSelectedTicker(cleaned);
  };

  return (
    <div className="space-y-6">
      {/* Product Introduction & Live Demo Entry */}
      <section className="bg-surface border border-border rounded p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2 max-w-3xl">
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
              FinSight AI
            </h1>
            <p className="text-sm font-medium text-text">
              Transform Financial Data into Actionable Intelligence.
            </p>
            <p className="text-xs text-text-muted leading-relaxed">
              An autonomous equity and earnings research terminal for US SEC-listed companies. Every number traces to deterministic Python calculations over live SEC EDGAR XBRL filings and configured market data feeds, with grounded RAG citations and verification checks before any report is finalized.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/company/${encodeURIComponent(selectedTicker)}`}
              className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded border border-border bg-accent text-white hover:opacity-90 transition-opacity"
            >
              <span>Open {selectedTicker} Workspace</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              href="/providers"
              className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded border border-border bg-surface-elevated hover:bg-bg transition-colors"
            >
              <Server className="h-3.5 w-3.5" />
              <span>Provider Status</span>
            </Link>
          </div>
        </div>

        {/* Live Ticker Search Demo */}
        <div className="pt-2 border-t border-border space-y-3">
          <div className="text-xs font-semibold">Live US Equity Lookup</div>
          <form onSubmit={handleSubmit} className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[240px] max-w-md">
              <Search className="h-3.5 w-3.5 text-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search US SEC ticker (AAPL, MSFT, NVDA)"
                aria-label="Search US SEC ticker"
                className="w-full pl-8 pr-3 py-2 text-xs font-mono bg-bg border border-border rounded focus:outline-none focus:border-accent"
              />
            </div>
            <button
              type="submit"
              className="px-3 py-2 text-xs font-medium rounded border border-border bg-surface-elevated hover:bg-bg transition-colors"
            >
              Fetch Live Data
            </button>
            {["AAPL", "MSFT", "NVDA", "RELIANCE"].map((sym) => (
              <button
                key={sym}
                type="button"
                onClick={() => {
                  setSearchInput(sym);
                  setSelectedTicker(sym);
                }}
                className={`px-2.5 py-2 text-xs font-mono rounded border transition-colors ${
                  selectedTicker === sym
                    ? "border-accent text-accent bg-accent/10"
                    : "border-border bg-bg text-text-muted hover:text-text"
                }`}
              >
                {sym}
              </button>
            ))}
          </form>

          {searchQuery.data?.notice && (
            <div className="p-3 rounded border border-warn/40 bg-warn/10 text-xs text-warn">
              {searchQuery.data.notice}
            </div>
          )}

          {searchQuery.data && searchQuery.data.results.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {searchQuery.data.results.slice(0, 5).map((item) => (
                <button
                  key={item.ticker}
                  type="button"
                  onClick={() => setSelectedTicker(item.ticker)}
                  className="px-2.5 py-1 text-[11px] font-mono rounded border border-border bg-bg hover:border-accent text-left"
                >
                  <span className="font-semibold text-text">{item.ticker}</span>{" "}
                  <span className="text-text-muted">{item.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Live Demo Snapshot Preview */}
      <section className="bg-surface border border-border rounded p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">
            Live Data Preview: <span className="font-mono">{selectedTicker}</span>
          </h2>
          <div className="flex items-center gap-3">
            {snapshotQuery.data && (
              <span className="text-[11px] font-mono text-text-muted tabular-nums">
                as of {new Date(snapshotQuery.data.as_of).toISOString()}
              </span>
            )}
            {snapshotQuery.isSuccess && (
              <Link
                href={`/company/${encodeURIComponent(snapshotQuery.data.ticker)}`}
                className="text-xs font-mono text-accent hover:underline"
              >
                Open 8-Tab Analysis
              </Link>
            )}
          </div>
        </div>

        {snapshotQuery.isLoading ? (
          <div className="h-32 rounded bg-surface-elevated animate-pulse" />
        ) : snapshotQuery.isError ? (
          <div className="p-4 rounded border border-loss/40 bg-loss/10 text-xs text-loss space-y-1">
            <div className="font-semibold">Ticker Not Available in US SEC EDGAR</div>
            <div>{(snapshotQuery.error as Error).message}</div>
          </div>
        ) : snapshotQuery.data ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="p-3.5 rounded border border-border bg-bg space-y-1">
              <div className="text-text-muted">Entity & Regulatory ID</div>
              <div className="font-semibold">{snapshotQuery.data.profile.name}</div>
              <div className="font-mono text-[11px] text-text-muted">
                CIK {snapshotQuery.data.profile.cik} | {snapshotQuery.data.profile.exchange || "US"}
              </div>
              <div className="text-[11px] text-text-muted">
                Source: {snapshotQuery.data.profile.provenance.source}
              </div>
            </div>

            <div className="p-3.5 rounded border border-border bg-bg space-y-1">
              <div className="text-text-muted">Market Quote</div>
              {snapshotQuery.data.quote ? (
                <>
                  <div className="font-mono text-base font-semibold tabular-nums">
                    ${snapshotQuery.data.quote.price.toFixed(2)}
                  </div>
                  <div className="text-[11px] font-mono text-text-muted">
                    {snapshotQuery.data.quote.provenance.feed_type} | source:{" "}
                    {snapshotQuery.data.quote.provenance.source}
                  </div>
                </>
              ) : (
                <div className="text-[11px] text-warn">
                  {snapshotQuery.data.quote_notice?.message ||
                    "Quote unavailable: configure FMP_API_KEY or ALPHA_VANTAGE_API_KEY."}
                </div>
              )}
            </div>

            <div className="p-3.5 rounded border border-border bg-bg space-y-1">
              <div className="text-text-muted">
                Verified Metrics ({metricsQuery.data?.fiscal_period || "Annual"})
              </div>
              {metricsQuery.data ? (
                <div className="space-y-1 font-mono text-[11px] tabular-nums">
                  {metricsQuery.data.metrics
                    .filter((m) =>
                      ["revenue_growth_yoy", "gross_margin", "operating_margin", "free_cash_flow"].includes(
                        m.metric_id
                      )
                    )
                    .map((m) => (
                      <div key={m.metric_id} className="flex justify-between gap-2">
                        <span className="text-text-muted">{m.label}:</span>
                        <span className="font-semibold">{formatMetricValue(m)}</span>
                      </div>
                    ))}
                </div>
              ) : (
                <div className="text-[11px] text-text-muted">Computing metrics...</div>
              )}
            </div>
          </div>
        ) : null}
      </section>

      {/* Capabilities, Data Sources & Explicit Limits */}
      <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
        <div className="bg-surface border border-border rounded p-4 space-y-2">
          <div className="flex items-center gap-2 font-semibold">
            <Database className="h-4 w-4 text-accent" />
            <span>SEC EDGAR Primary Source</span>
          </div>
          <p className="text-text-muted leading-relaxed">
            Company tickers, submissions, 10-K/10-Q/8-K filings, XBRL companyfacts, and Exhibit 99.1 earnings releases fetched from sec.gov within the 10 req/s policy.
          </p>
        </div>

        <div className="bg-surface border border-border rounded p-4 space-y-2">
          <div className="flex items-center gap-2 font-semibold">
            <Scale className="h-4 w-4 text-accent" />
            <span>Deterministic Calculations</span>
          </div>
          <p className="text-text-muted leading-relaxed">
            All 14 financial ratios and statement margins run in pure unit-tested Python. LLMs interpret verified results and never compute figures.
          </p>
        </div>

        <div className="bg-surface border border-border rounded p-4 space-y-2">
          <div className="flex items-center gap-2 font-semibold">
            <FileSearch className="h-4 w-4 text-accent" />
            <span>Hybrid RAG & Citations</span>
          </div>
          <p className="text-text-muted leading-relaxed">
            Section-parsed filings stored in PostgreSQL pgvector and full-text search. Weak retrieval refuses speculation instead of guessing.
          </p>
        </div>

        <div className="bg-surface border border-border rounded p-4 space-y-2">
          <div className="flex items-center gap-2 font-semibold">
            <ShieldCheck className="h-4 w-4 text-accent" />
            <span>Scope & Plan Limits</span>
          </div>
          <p className="text-text-muted leading-relaxed">
            Covers listed US equities only (non-US symbols return out-of-scope errors). Quotes, consensus estimates, and transcripts depend on active provider keys and plan tiers.
          </p>
        </div>
      </section>

      {/* Live Provider Summary & Research Disclaimer */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <div className="bg-surface border border-border rounded p-4 space-y-2">
          <div className="font-semibold">Live Provider Readiness</div>
          {providersQuery.data ? (
            <div className="space-y-1.5">
              {providersQuery.data.providers.map((p) => {
                const avail = p.capabilities.filter((c) => c.status === "available").length;
                return (
                  <div key={p.provider_id} className="flex items-center justify-between font-mono">
                    <span className="flex items-center gap-1.5">
                      {avail > 0 ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-gain" />
                      ) : (
                        <AlertTriangle className="h-3.5 w-3.5 text-warn" />
                      )}
                      <span>{p.name}</span>
                    </span>
                    <span className="text-text-muted tabular-nums">
                      {avail}/{p.capabilities.length} available
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="text-text-muted">Loading provider status...</div>
          )}
        </div>

        <div className="bg-surface border border-border rounded p-4 space-y-2">
          <div className="font-semibold">Informational Research Disclaimer</div>
          <p className="text-text-muted leading-relaxed">
            FinSight AI provides automated financial research tools for educational and analytical workflows only. Output does not constitute investment, legal, or tax advice. Review our{" "}
            <Link href="/terms" className="text-accent hover:underline">
              Terms and Conditions
            </Link>{" "}
            and{" "}
            <Link href="/privacy" className="text-accent hover:underline">
              Privacy Policy
            </Link>
            .
          </p>
        </div>
      </section>
    </div>
  );
}
