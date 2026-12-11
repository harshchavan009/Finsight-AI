"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Database,
  FileSearch,
  Scale,
  Search,
  Server,
  ShieldCheck,
  Workflow,
} from "lucide-react";
import { DataStateError } from "@/components/DataStateError";
import { MarketTerrainHero } from "@/components/landing/MarketTerrainHero";
import {
  fetchCompanyMetrics,
  fetchCompanySnapshot,
  fetchMarketStrip,
  fetchProviderStatus,
  MetricResult,
  searchTickers,
} from "@/lib/api";
import { formatCompactCurrency, formatIsoShort } from "@/lib/format";

function formatMetricValue(m: MetricResult): string {
  if (m.value === null || m.status !== "ok") return "n/a";
  if (m.unit === "percent") return `${m.value.toFixed(2)}%`;
  if (m.unit === "multiple") return `${m.value.toFixed(2)}x`;
  if (m.unit === "ratio") return m.value.toFixed(2);
  return formatCompactCurrency(m.value, "USD");
}

const WALKTHROUGH_MODULES = [
  {
    id: "workspace",
    eyebrow: "01 | Company Research",
    title: "Single-Ticker Financial Workspace",
    summary:
      "Inspect SEC EDGAR XBRL income statements, balance sheets, cash flows, historical price action with earnings markers, and peer multiples in a resizable research desk.",
    href: "/company/AAPL",
    cta: "Open Company Workspace",
    media: "/media/workspace-preview.svg",
    alt: "FinSight AI Company Workspace architecture schematic",
  },
  {
    id: "theatre",
    eyebrow: "02 | Multi-Agent Pipeline",
    title: "Autonomous Analyst Theatre",
    summary:
      "LangGraph orchestrates parallel fundamental, filings, earnings, transcript, risk, and peer agents, pausing on request for human review before running numeric verification.",
    href: "/analyst",
    cta: "Open Analyst Theatre",
    media: "/media/agent-theatre-preview.svg",
    alt: "LangGraph multi-agent orchestration schematic",
  },
  {
    id: "rag",
    eyebrow: "03 | Evidence & Citations",
    title: "Hybrid RAG with SEC Section Citations",
    summary:
      "Filings are segmented cleanly (Risk Factors, MD&A, Footnotes) and indexed in pgvector plus PostgreSQL full-text search. Weak evidence declines speculation.",
    href: "/company/AAPL?tab=ask",
    cta: "Inspect Filings & Ask",
    media: "/media/filing-reader-preview.svg",
    alt: "Split-pane SEC filing and RAG citation schematic",
  },
  {
    id: "metrics",
    eyebrow: "04 | Verified Computation",
    title: "Deterministic Python Ledger & PDF Export",
    summary:
      "Every margin, growth rate, leverage ratio, and cash flow figure executes in unit-tested Python with explicit XBRL accession inputs before PDF report compilation.",
    href: "/reports",
    cta: "Browse Reports Library",
    media: "/media/metrics-ledger-preview.svg",
    alt: "Deterministic financial metrics calculation schematic",
  },
];

export default function HomePage() {
  const [searchInput, setSearchInput] = useState("AAPL");
  const [selectedTicker, setSelectedTicker] = useState("AAPL");

  const marketStripQuery = useQuery({
    queryKey: ["market-strip"],
    queryFn: fetchMarketStrip,
  });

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
    <div className="space-y-12">
      {/* Full-Bleed Editorial Hero with Live Data-Driven 3D Terrain */}
      <section className="relative -mx-4 sm:-mx-8 -mt-8 sm:-mt-12 border-b border-border overflow-hidden">
        <MarketTerrainHero points={marketStripQuery.data?.terrain_series ?? []} />

        <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-8 pt-10 sm:pt-14 pb-8 space-y-8">
          <div className="flex flex-wrap items-start justify-between gap-6">
            <div className="space-y-3 max-w-3xl">
              <div className="inline-flex items-center gap-2 px-2.5 py-1 text-[11px] font-mono uppercase tracking-wider rounded border border-border bg-surface/90 text-text-muted">
                <span>US SEC-Listed Equities Desk</span>
                <span className="text-border">|</span>
                <span>Zero Fabricated Figures</span>
              </div>

              <h1 className="font-serif text-4xl sm:text-5xl font-semibold tracking-tight text-text">
                FinSight AI
              </h1>
              <p className="text-base sm:text-lg font-medium text-text">
                Transform Financial Data into Actionable Intelligence.
              </p>
              <p className="text-xs sm:text-sm text-text-muted leading-relaxed max-w-2xl">
                An editorial financial research terminal built for equity and earnings analysis across US public companies. Live SEC EDGAR filings, unit-tested Python calculations, hybrid RAG citations, and audited multi-agent synthesis.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              <Link
                href={`/company/${encodeURIComponent(selectedTicker)}`}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded border border-border bg-accent-solid text-white hover:opacity-90 transition-opacity"
              >
                <span>Open {selectedTicker} Workspace</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <Link
                href="/markets"
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded border border-border bg-surface/90 text-text hover:bg-surface-elevated transition-colors"
              >
                <Server className="h-3.5 w-3.5 text-text-muted" />
                <span>Market Overview</span>
              </Link>
            </div>
          </div>

          {/* Interactive US Equity Lookup Form */}
          <div className="p-4 sm:p-5 rounded border border-border bg-surface/90 backdrop-blur-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-text">Live US Equity Lookup</div>
              <div className="text-[11px] font-mono text-text-muted">
                Or press Cmd+K / Ctrl+K anywhere to jump
              </div>
            </div>

            <form onSubmit={handleSubmit} className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[220px] max-w-md">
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
                className="px-3.5 py-2 text-xs font-medium rounded border border-border bg-surface-elevated text-text hover:bg-bg transition-colors"
              >
                Fetch Live Data
              </button>

              <div className="flex items-center gap-1.5 ml-auto">
                {["AAPL", "MSFT", "NVDA"].map((sym) => (
                  <button
                    key={sym}
                    type="button"
                    onClick={() => {
                      setSearchInput(sym);
                      setSelectedTicker(sym);
                    }}
                    className={`px-2.5 py-1.5 text-xs font-mono rounded border transition-colors ${
                      selectedTicker === sym
                        ? "border-accent bg-accent/15 text-accent font-semibold"
                        : "border-border bg-bg text-text-muted hover:text-text"
                    }`}
                  >
                    {sym}
                  </button>
                ))}
              </div>
            </form>

            {searchQuery.isError && (
              <DataStateError
                title="Ticker Lookup Error"
                error={searchQuery.error}
                onRetry={() => searchQuery.refetch()}
              />
            )}

            {searchQuery.data && (
              <div className="space-y-1.5">
                {searchQuery.data.notice && (
                  <div className="text-xs text-warn font-mono">{searchQuery.data.notice}</div>
                )}
                {searchQuery.data.results.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {searchQuery.data.results.slice(0, 5).map((item) => (
                      <button
                        key={item.ticker}
                        type="button"
                        onClick={() => setSelectedTicker(item.ticker)}
                        className="px-2.5 py-1 text-xs rounded border border-border bg-bg hover:border-accent text-left"
                      >
                        <span className="font-mono font-semibold text-accent mr-1.5">
                          {item.ticker}
                        </span>
                        <span className="text-text-muted">{item.name}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Live Market / Fundamental Terrain Strip */}
          <div
            data-testid="live-market-strip"
            className="rounded border border-border bg-surface/95 backdrop-blur-sm overflow-hidden"
          >
            <div className="px-4 py-2.5 border-b border-border bg-surface-elevated/70 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-text">
                  {marketStripQuery.data?.headline ?? "Loading Live Market Strip..."}
                </span>
                {marketStripQuery.data && (
                  <span className="px-1.5 py-0.5 rounded border border-border bg-bg text-text-muted">
                    {marketStripQuery.data.mode === "market_prices"
                      ? "Market Prices"
                      : "SEC XBRL Benchmarks"}
                  </span>
                )}
              </div>
              {marketStripQuery.data && (
                <span className="text-text-muted">
                  As of {formatIsoShort(marketStripQuery.data.as_of)}
                </span>
              )}
            </div>

            {marketStripQuery.isLoading ? (
              <div className="p-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-12 rounded bg-surface-elevated animate-pulse" />
                ))}
              </div>
            ) : marketStripQuery.isError ? (
              <div className="p-4">
                <DataStateError
                  title="Market Strip Unavailable"
                  error={marketStripQuery.error}
                  onRetry={() => marketStripQuery.refetch()}
                />
              </div>
            ) : marketStripQuery.data ? (
              <div className="divide-y divide-border">
                {marketStripQuery.data.quote_notice && (
                  <div className="px-4 py-2 bg-warn/10 text-[11px] text-warn flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {marketStripQuery.data.quote_notice.message} Terrain elevation currently tracks live SEC EDGAR XBRL fundamentals.
                    </span>
                    <Link href="/providers" className="underline font-medium shrink-0">
                      Check Provider Status
                    </Link>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-border">
                  {marketStripQuery.data.items.slice(0, 6).map((item) => {
                    const delta = item.delta_pct ?? 0;
                    const positive = delta >= 0;
                    return (
                      <Link
                        key={item.id}
                        href={item.href}
                        className="px-3.5 py-2.5 hover:bg-surface-elevated/60 transition-colors flex flex-col justify-between gap-1"
                      >
                        <div className="flex items-center justify-between gap-1 text-[11px] font-mono">
                          <span className="font-semibold text-accent">{item.symbol}</span>
                          <span className="text-text-muted truncate">{item.source}</span>
                        </div>
                        <div className="text-[11px] text-text-muted truncate">{item.label}</div>
                        <div className="flex items-center justify-between font-mono text-xs tabular-nums">
                          <span className="font-semibold text-text">
                            {item.value === null
                              ? "n/a"
                              : item.unit === "USD"
                              ? `$${item.value.toFixed(2)}`
                              : `${item.value.toFixed(2)}%`}
                          </span>
                          {item.delta_pct !== null && (
                            <span
                              className={`inline-flex items-center gap-0.5 text-[11px] ${
                                positive ? "text-gain" : "text-loss"
                              }`}
                            >
                              {positive ? (
                                <ArrowUpRight className="h-3 w-3" />
                              ) : (
                                <ArrowDownRight className="h-3 w-3" />
                              )}
                              <span>
                                {positive ? "+" : ""}
                                {item.delta_pct.toFixed(2)}%
                              </span>
                            </span>
                          )}
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      {/* Live Company Preview Card */}
      <section className="bg-surface border border-border rounded p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-wider text-text-muted">
              Verified SEC EDGAR + Python Metrics Preview
            </div>
            <h2 className="font-serif text-xl font-semibold">
              Live Data Preview: <span className="font-mono text-accent">{selectedTicker}</span>
            </h2>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <Link href="/compare" className="text-text-muted hover:text-text hover:underline">
              Compare Peers
            </Link>
            <Link
              href={`/company/${encodeURIComponent(selectedTicker)}`}
              className="inline-flex items-center gap-1 text-accent font-medium hover:underline"
            >
              <span>Open Full Analysis</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        {snapshotQuery.isLoading ? (
          <div className="h-36 rounded bg-surface-elevated animate-pulse" />
        ) : snapshotQuery.isError ? (
          <DataStateError
            title={`Failed to load ${selectedTicker}`}
            error={snapshotQuery.error}
            onRetry={() => snapshotQuery.refetch()}
          />
        ) : snapshotQuery.data ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="p-3.5 rounded bg-bg border border-border space-y-1.5">
              <div className="text-[11px] font-mono uppercase text-text-muted">
                SEC EDGAR Profile
              </div>
              <div className="text-sm font-semibold text-text">
                {snapshotQuery.data.profile.name}
              </div>
              <div className="font-mono text-[11px] text-text-muted">
                CIK {snapshotQuery.data.profile.cik} |{" "}
                {snapshotQuery.data.profile.sic_description || "US Registrant"}
              </div>
              <div className="text-[11px] font-mono text-text-muted">
                Source: {snapshotQuery.data.profile.provenance.source} | As of{" "}
                {formatIsoShort(snapshotQuery.data.as_of)}
              </div>
            </div>

            <div className="p-3.5 rounded bg-bg border border-border space-y-1.5">
              <div className="text-[11px] font-mono uppercase text-text-muted">
                Market Quote Feed
              </div>
              {snapshotQuery.data.quote ? (
                <>
                  <div className="text-lg font-mono font-semibold tabular-nums">
                    ${snapshotQuery.data.quote.price.toFixed(2)}
                  </div>
                  <div className="text-[11px] font-mono text-text-muted">
                    {snapshotQuery.data.quote.provenance.source} (
                    {snapshotQuery.data.quote.provenance.is_delayed ? "Delayed" : "Real-time"})
                  </div>
                </>
              ) : (
                <div className="text-[11px] text-warn leading-relaxed">
                  {snapshotQuery.data.quote_notice?.message ||
                    "Quote feed unavailable without FMP or Alpha Vantage key."}
                </div>
              )}
            </div>

            <div className="p-3.5 rounded bg-bg border border-border space-y-1.5">
              <div className="text-[11px] font-mono uppercase text-text-muted">
                Python Financial Metrics ({metricsQuery.data?.fiscal_period || "Annual"})
              </div>
              {metricsQuery.isLoading ? (
                <div className="h-16 rounded bg-surface animate-pulse" />
              ) : metricsQuery.isError ? (
                <DataStateError
                  title="Metrics Error"
                  error={metricsQuery.error}
                  onRetry={() => metricsQuery.refetch()}
                />
              ) : metricsQuery.data ? (
                <div className="grid grid-cols-2 gap-x-3 gap-y-1 font-mono tabular-nums text-[11px]">
                  {metricsQuery.data.metrics
                    .filter((m) =>
                      [
                        "revenue_growth_yoy",
                        "gross_margin",
                        "operating_margin",
                        "net_margin",
                        "roe_average_equity",
                        "free_cash_flow",
                      ].includes(m.metric_id)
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

      {/* Editorial Product Walkthrough with Architectural Plates */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-3">
          <div>
            <div className="font-mono text-[11px] uppercase tracking-wider text-text-muted">
              Platform Architecture
            </div>
            <h2 className="font-serif text-2xl font-semibold tracking-tight text-text">
              Inside The Analyst&apos;s Desk
            </h2>
          </div>
          <Link href="/credits" className="text-xs text-text-muted hover:text-text hover:underline">
            Media & Data Credits
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {WALKTHROUGH_MODULES.map((mod) => (
            <article
              key={mod.id}
              className="rounded border border-border bg-surface overflow-hidden flex flex-col justify-between"
            >
              <div className="border-b border-border bg-bg/60 aspect-[16/9] relative overflow-hidden">
                <Image
                  src={mod.media}
                  alt={mod.alt}
                  fill
                  unoptimized
                  className="object-cover"
                />
              </div>

              <div className="p-5 space-y-3 flex-1 flex flex-col justify-between">
                <div className="space-y-1.5">
                  <div className="font-mono text-[11px] uppercase tracking-wider text-accent">
                    {mod.eyebrow}
                  </div>
                  <h3 className="font-serif text-xl font-semibold text-text">{mod.title}</h3>
                  <p className="text-xs text-text-muted leading-relaxed">{mod.summary}</p>
                </div>

                <div className="pt-2 border-t border-border">
                  <Link
                    href={mod.href}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-accent hover:underline"
                  >
                    <span>{mod.cta}</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Core Integrity Pillars */}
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
            Section-parsed filings stored in PostgreSQL pgvector and full-text search. Weak retrieval declines speculation instead of guessing.
          </p>
        </div>

        <div className="bg-surface border border-border rounded p-4 space-y-2">
          <div className="flex items-center gap-2 font-semibold">
            <Workflow className="h-4 w-4 text-accent" />
            <span>Verification Audit Gate</span>
          </div>
          <p className="text-text-muted leading-relaxed">
            Every claim inside synthesized briefs is cross-checked against computed Python metrics and cited sources; unverified assertions are removed before output.
          </p>
        </div>
      </section>

      {/* Live Provider Summary & Research Disclaimer */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <div className="bg-surface border border-border rounded p-4 space-y-2">
          <div className="flex items-center justify-between">
            <div className="font-semibold flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-accent" />
              <span>Live Provider Readiness</span>
            </div>
            <Link href="/providers" className="text-[11px] text-accent hover:underline">
              Full Matrix
            </Link>
          </div>
          {providersQuery.isError ? (
            <DataStateError
              title="Provider Status"
              error={providersQuery.error}
              onRetry={() => providersQuery.refetch()}
            />
          ) : providersQuery.data ? (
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
            <div className="h-14 rounded bg-surface-elevated animate-pulse" />
          )}
        </div>

        <div className="bg-surface border border-border rounded p-4 space-y-2">
          <div className="font-semibold">Informational Research Disclaimer</div>
          <p className="text-text-muted leading-relaxed">
            FinSight AI covers listed US SEC equities only and provides automated research workflows for informational and educational analysis. Output does not constitute investment, legal, or tax advice. Inspect{" "}
            <Link href="/credits" className="text-accent hover:underline">
              Media & Data Credits
            </Link>
            ,{" "}
            <Link href="/terms" className="text-accent hover:underline">
              Terms and Conditions
            </Link>
            , and{" "}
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
