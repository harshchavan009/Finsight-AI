"use client";

import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BookmarkCheck,
  BookmarkPlus,
  ExternalLink,
  Info,
} from "lucide-react";
import { PriceChart } from "@/components/PriceChart";
import { AskTab } from "@/components/company/AskTab";
import { EarningsTab } from "@/components/company/EarningsTab";
import { FinancialsTab } from "@/components/company/FinancialsTab";
import { PeersTab } from "@/components/company/PeersTab";
import { ReportTab } from "@/components/company/ReportTab";
import { TranscriptTab } from "@/components/company/TranscriptTab";
import {
  addWatchlistItem,
  fetchCompanyEarnings,
  fetchCompanyFilings,
  fetchCompanyMetrics,
  fetchCompanyPrices,
  fetchCompanySnapshot,
  fetchWatchlist,
  getQuoteStreamUrl,
  MetricResult,
  NormalizedQuote,
  ProviderNotice,
  removeWatchlistItem,
} from "@/lib/api";
import { formatCompactCurrency, formatIsoShort, formatSignedDelta } from "@/lib/format";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "financials", label: "Financials" },
  { id: "earnings", label: "Earnings" },
  { id: "filings", label: "Filings" },
  { id: "transcript", label: "Transcript" },
  { id: "peers", label: "Peers" },
  { id: "ask", label: "Ask" },
  { id: "report", label: "Report" },
] as const;

type TabId = (typeof TABS)[number]["id"];

function formatMetricValue(m: MetricResult): string {
  if (m.value === null || m.status !== "ok") return "n/a";
  if (m.unit === "percent") return `${m.value.toFixed(2)}%`;
  if (m.unit === "multiple") return `${m.value.toFixed(2)}x`;
  if (m.unit === "ratio") return m.value.toFixed(2);
  return formatCompactCurrency(m.value, "USD");
}

function CompanyPageContent() {
  const params = useParams<{ ticker: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const queryClient = useQueryClient();

  const rawTicker = decodeURIComponent(params.ticker || "AAPL").toUpperCase();
  const tabParam = searchParams.get("tab") as TabId | null;
  const activeTab: TabId = TABS.some((t) => t.id === tabParam) ? (tabParam as TabId) : "overview";

  const [priceRange, setPriceRange] = useState<"1M" | "3M" | "6M" | "1Y" | "5Y">("1Y");
  const [liveState, setLiveState] = useState<{
    ticker: string;
    quote: NormalizedQuote | null;
    notice: ProviderNotice | null;
  } | null>(null);
  const [expandedMetric, setExpandedMetric] = useState<string | null>(null);
  const [filingsFilter, setFilingsFilter] = useState<string>("ALL");

  const snapshotQuery = useQuery({
    queryKey: ["company-snapshot", rawTicker],
    queryFn: () => fetchCompanySnapshot(rawTicker),
  });

  const metricsQuery = useQuery({
    queryKey: ["company-metrics", rawTicker, "annual"],
    queryFn: () => fetchCompanyMetrics(rawTicker, "annual"),
    enabled: snapshotQuery.isSuccess,
  });

  const pricesQuery = useQuery({
    queryKey: ["company-prices", rawTicker, priceRange],
    queryFn: () => fetchCompanyPrices(rawTicker, priceRange),
    enabled: snapshotQuery.isSuccess,
  });

  const earningsQuery = useQuery({
    queryKey: ["company-earnings", rawTicker],
    queryFn: () => fetchCompanyEarnings(rawTicker),
    enabled: snapshotQuery.isSuccess,
  });

  const filingsQuery = useQuery({
    queryKey: ["company-filings", rawTicker],
    queryFn: () => fetchCompanyFilings(rawTicker),
    enabled: snapshotQuery.isSuccess && activeTab === "filings",
  });

  const watchlistQuery = useQuery({
    queryKey: ["watchlist"],
    queryFn: fetchWatchlist,
  });

  const inWatchlist = useMemo(
    () => watchlistQuery.data?.items.some((i) => i.ticker === rawTicker) ?? false,
    [watchlistQuery.data, rawTicker]
  );

  const toggleWatchlistMutation = useMutation({
    mutationFn: async () => {
      if (inWatchlist) {
        await removeWatchlistItem(rawTicker);
      } else {
        await addWatchlistItem(rawTicker);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["watchlist"] });
    },
  });

  // Live SSE quote stream for active company
  useEffect(() => {
    if (!snapshotQuery.isSuccess) return;

    const es = new EventSource(getQuoteStreamUrl([rawTicker]));
    es.addEventListener("quotes", (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as {
          updates: Array<{
            ticker: string;
            quote: NormalizedQuote | null;
            notice: ProviderNotice | null;
          }>;
        };
        const match = parsed.updates.find((u) => u.ticker === rawTicker);
        if (match) {
          setLiveState({ ticker: rawTicker, quote: match.quote, notice: match.notice });
        }
      } catch {
        // Ignore malformed frame
      }
    });
    return () => es.close();
  }, [rawTicker, snapshotQuery.isSuccess]);

  const activeLive = liveState?.ticker === rawTicker ? liveState : null;
  const displayedQuote = activeLive ? activeLive.quote : snapshotQuery.data?.quote ?? null;
  const displayedQuoteNotice = activeLive
    ? activeLive.notice
    : snapshotQuery.data?.quote_notice ?? null;

  const setTab = (id: TabId) => {
    router.replace(`/company/${encodeURIComponent(rawTicker)}?tab=${id}`);
  };

  if (snapshotQuery.isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-28 rounded bg-surface border border-border animate-pulse" />
        <div className="h-10 rounded bg-surface border border-border animate-pulse" />
        <div className="h-72 rounded bg-surface border border-border animate-pulse" />
      </div>
    );
  }

  if (snapshotQuery.isError) {
    return (
      <div className="bg-surface border border-loss/40 rounded p-6 space-y-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-loss">
          <AlertTriangle className="h-4 w-4" />
          <span>Unable to Load {rawTicker}</span>
        </div>
        <p className="text-xs text-text-muted">{(snapshotQuery.error as Error).message}</p>
        <p className="text-xs text-text-muted">
          Use Cmd+K / Ctrl+K to search listed US equities covered by SEC EDGAR (for example AAPL, MSFT, NVDA).
        </p>
      </div>
    );
  }

  const snap = snapshotQuery.data!;
  const deltaPct = displayedQuote?.change_percent ?? null;
  const isGain = deltaPct !== null && deltaPct >= 0;

  return (
    <div className="space-y-5">
      {/* Company Header */}
      <section className="bg-surface border border-border rounded p-4 sm:p-5 flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight font-mono">{snap.ticker}</h1>
            <span className="text-base font-medium text-text">{snap.profile.name}</span>
            {snap.profile.exchange && (
              <span className="px-2 py-0.5 text-[11px] font-mono rounded border border-border bg-bg text-text-muted">
                {snap.profile.exchange}
              </span>
            )}
          </div>
          <div className="text-xs text-text-muted font-mono flex flex-wrap items-center gap-3">
            <span>CIK {snap.profile.cik}</span>
            <span>SIC {snap.profile.sic || "n/a"}</span>
            {snap.profile.sic_description && <span>{snap.profile.sic_description}</span>}
            <span>Source: {snap.profile.provenance.source}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          {displayedQuote ? (
            <div className="text-right space-y-0.5">
              <div className="flex items-center justify-end gap-2">
                <span className="text-xl font-mono font-semibold tabular-nums">
                  ${displayedQuote.price.toFixed(2)}
                </span>
                {deltaPct !== null && (
                  <span
                    className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 text-xs font-mono rounded border tabular-nums ${
                      isGain
                        ? "text-gain border-gain/40 bg-gain/10"
                        : "text-loss border-loss/40 bg-loss/10"
                    }`}
                  >
                    {isGain ? (
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    ) : (
                      <ArrowDownRight className="h-3.5 w-3.5" />
                    )}
                    {formatSignedDelta(deltaPct, "%")}
                  </span>
                )}
              </div>
              <div className="text-[11px] font-mono text-text-muted tabular-nums">
                {displayedQuote.provenance.is_delayed ? "delayed" : "real-time"} |{" "}
                {displayedQuote.provenance.source} | as of{" "}
                {formatIsoShort(displayedQuote.provenance.as_of)}
              </div>
            </div>
          ) : (
            <div className="max-w-xs p-2.5 rounded border border-warn/40 bg-warn/10 text-[11px] text-warn">
              <div className="font-semibold">Quote Unavailable</div>
              <div className="truncate" title={displayedQuoteNotice?.message}>
                {displayedQuoteNotice?.message || "No market quote provider configured."}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => toggleWatchlistMutation.mutate()}
            disabled={toggleWatchlistMutation.isPending}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded border transition-colors ${
              inWatchlist
                ? "border-accent text-accent bg-accent/10"
                : "border-border bg-surface-elevated hover:bg-bg text-text"
            }`}
          >
            {inWatchlist ? (
              <>
                <BookmarkCheck className="h-3.5 w-3.5" />
                <span>In Watchlist</span>
              </>
            ) : (
              <>
                <BookmarkPlus className="h-3.5 w-3.5" />
                <span>Watchlist</span>
              </>
            )}
          </button>
        </div>
      </section>

      {/* Module Tabs */}
      <div
        role="tablist"
        aria-label="Company analysis modules"
        onKeyDown={(e) => {
          const idx = TABS.findIndex((t) => t.id === activeTab);
          if (e.key === "ArrowRight") {
            e.preventDefault();
            setTab(TABS[(idx + 1) % TABS.length].id);
          } else if (e.key === "ArrowLeft") {
            e.preventDefault();
            setTab(TABS[(idx - 1 + TABS.length) % TABS.length].id);
          }
        }}
        className="flex items-center gap-1 overflow-x-auto border-b border-border pb-px"
      >
        {TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(tab.id)}
              className={`px-3 py-2 text-xs font-medium rounded-t border-b-2 whitespace-nowrap transition-colors ${
                active
                  ? "border-accent text-text bg-surface"
                  : "border-transparent text-text-muted hover:text-text"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Overview Tab */}
      {activeTab === "overview" && (
        <div className="space-y-5">
          <PriceChart
            ticker={snap.ticker}
            bars={pricesQuery.data?.bars ?? []}
            earnings={earningsQuery.data?.events ?? []}
            notice={pricesQuery.data?.notice ?? null}
            source={pricesQuery.data?.source ?? null}
            range={priceRange}
            onRangeChange={setPriceRange}
            isLoading={pricesQuery.isLoading}
          />

          {/* Key Ratios Grid */}
          <section className="bg-surface border border-border rounded overflow-hidden">
            <div className="px-4 py-2.5 border-b border-border flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold">
                Deterministic Key Metrics ({metricsQuery.data?.fiscal_period || "Annual"})
              </div>
              {metricsQuery.data && (
                <div className="text-[11px] font-mono text-text-muted tabular-nums">
                  Pure Python Calculation | as of {formatIsoShort(metricsQuery.data.as_of)}
                </div>
              )}
            </div>

            {metricsQuery.isLoading ? (
              <div className="p-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="h-16 rounded bg-surface-elevated animate-pulse" />
                ))}
              </div>
            ) : metricsQuery.data ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-px bg-border">
                {metricsQuery.data.metrics.map((m) => {
                  const isOpen = expandedMetric === m.metric_id;
                  return (
                    <div key={m.metric_id} className="bg-surface p-3.5 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-[11px] text-text-muted">{m.label}</span>
                        <button
                          type="button"
                          onClick={() => setExpandedMetric(isOpen ? null : m.metric_id)}
                          aria-label={`Inspect formula for ${m.label}`}
                          className="text-text-muted hover:text-text"
                        >
                          <Info className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-base font-mono font-semibold tabular-nums">
                          {formatMetricValue(m)}
                        </span>
                        <span
                          className={`text-[10px] font-mono ${
                            m.status === "ok"
                              ? "text-gain"
                              : m.status === "undefined"
                                ? "text-loss"
                                : "text-warn"
                          }`}
                        >
                          {m.status}
                        </span>
                      </div>
                      {m.reason && <div className="text-[10px] text-warn">{m.reason}</div>}
                      {isOpen && (
                        <div className="pt-1.5 border-t border-border text-[10px] font-mono text-text-muted space-y-1">
                          <div>Formula: {m.formula}</div>
                          {Object.entries(m.inputs).map(([k, inp]) => (
                            <div key={k} className="truncate">
                              {k}: {inp.value ?? "null"} ({inp.source})
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : null}
          </section>

          {/* Recent Earnings / Filing Events + Recent SEC Filings */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section className="bg-surface border border-border rounded overflow-hidden">
              <div className="px-4 py-2.5 border-b border-border flex items-center justify-between">
                <span className="text-xs font-semibold">Recent Earnings & Filing Dates</span>
                {earningsQuery.data && (
                  <span className="text-[10px] font-mono text-text-muted tabular-nums">
                    as of {formatIsoShort(earningsQuery.data.as_of)}
                  </span>
                )}
              </div>
              {earningsQuery.data?.notice && (
                <div className="px-4 py-2 border-b border-border bg-warn/10 text-[11px] text-warn">
                  {earningsQuery.data.notice.message}
                </div>
              )}
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-surface-elevated text-text-muted text-left border-b border-border">
                      <th className="py-2 px-3 font-medium">Period</th>
                      <th className="py-2 px-3 font-medium">Report Date</th>
                      <th className="py-2 px-3 font-medium text-right">EPS Act / Est</th>
                      <th className="py-2 px-3 font-medium text-right">Rev Act</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(earningsQuery.data?.events ?? []).slice(0, 6).map((ev, i) => (
                      <tr key={i} className="border-b border-border last:border-b-0">
                        <td className="py-2 px-3 font-mono">{ev.fiscal_period || ev.fiscal_date_ending}</td>
                        <td className="py-2 px-3 font-mono tabular-nums text-text-muted">
                          {ev.report_date || "n/a"}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">
                          {ev.eps_actual !== null ? `$${ev.eps_actual.toFixed(2)}` : "n/a"} /{" "}
                          {ev.eps_estimate !== null ? `$${ev.eps_estimate.toFixed(2)}` : "n/a"}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">
                          {formatCompactCurrency(ev.revenue_actual)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="bg-surface border border-border rounded overflow-hidden">
              <div className="px-4 py-2.5 border-b border-border flex items-center justify-between">
                <span className="text-xs font-semibold">Latest SEC Filings (sec.gov)</span>
                <button
                  type="button"
                  onClick={() => setTab("filings")}
                  className="text-[11px] font-mono text-accent hover:underline"
                >
                  View all
                </button>
              </div>
              <div className="divide-y divide-border text-xs">
                {snap.recent_filings.slice(0, 6).map((f) => (
                  <div
                    key={f.accession_number}
                    className="px-4 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2.5 font-mono">
                      <span className="px-1.5 py-0.5 rounded border border-border bg-bg">
                        {f.form}
                      </span>
                      <span className="text-text-muted tabular-nums">{f.filing_date}</span>
                      {f.is_amended && <span className="text-[10px] text-warn">AMENDED</span>}
                    </div>
                    <a
                      href={f.sec_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-accent hover:underline font-mono text-[11px]"
                    >
                      <span>sec.gov</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* Filings Tab (Live from SEC EDGAR) */}
      {activeTab === "filings" && (
        <section className="bg-surface border border-border rounded overflow-hidden">
          <div className="px-4 py-3 border-b border-border flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs font-semibold">
              SEC EDGAR Submissions for {snap.ticker} (CIK {snap.profile.cik})
            </div>
            <div className="flex items-center gap-1">
              {["ALL", "10-K", "10-Q", "8-K"].map((form) => (
                <button
                  key={form}
                  type="button"
                  onClick={() => setFilingsFilter(form)}
                  className={`px-2 py-1 text-[11px] font-mono rounded border ${
                    filingsFilter === form
                      ? "border-accent text-accent bg-accent/10"
                      : "border-border bg-bg text-text-muted hover:text-text"
                  }`}
                >
                  {form}
                </button>
              ))}
            </div>
          </div>
          {filingsQuery.isLoading ? (
            <div className="p-4 h-40 bg-surface-elevated animate-pulse" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-surface-elevated text-text-muted text-left border-b border-border">
                    <th className="py-2 px-4 font-medium">Form</th>
                    <th className="py-2 px-4 font-medium">Filing Date</th>
                    <th className="py-2 px-4 font-medium">Report Date</th>
                    <th className="py-2 px-4 font-medium">Accession Number</th>
                    <th className="py-2 px-4 font-medium text-right">Document</th>
                  </tr>
                </thead>
                <tbody>
                  {(filingsQuery.data?.filings ?? snap.recent_filings)
                    .filter((f) => filingsFilter === "ALL" || f.form.startsWith(filingsFilter))
                    .map((f) => (
                      <tr key={f.accession_number} className="border-b border-border last:border-b-0">
                        <td className="py-2 px-4 font-mono">
                          <span className="px-1.5 py-0.5 rounded border border-border bg-bg">
                            {f.form}
                          </span>
                        </td>
                        <td className="py-2 px-4 font-mono tabular-nums">{f.filing_date}</td>
                        <td className="py-2 px-4 font-mono tabular-nums text-text-muted">
                          {f.report_date || "n/a"}
                        </td>
                        <td className="py-2 px-4 font-mono text-text-muted">
                          {f.accession_number}
                        </td>
                        <td className="py-2 px-4 text-right">
                          <a
                            href={f.sec_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-accent hover:underline font-mono"
                          >
                            <span>Open Filing</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {activeTab === "financials" && <FinancialsTab ticker={snap.ticker} />}
      {activeTab === "earnings" && <EarningsTab ticker={snap.ticker} />}
      {activeTab === "transcript" && <TranscriptTab ticker={snap.ticker} />}
      {activeTab === "peers" && <PeersTab ticker={snap.ticker} />}
      {activeTab === "ask" && <AskTab ticker={snap.ticker} />}
      {activeTab === "report" && <ReportTab ticker={snap.ticker} />}
    </div>
  );
}

export default function CompanyPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-28 rounded bg-surface border border-border animate-pulse" />
          <div className="h-72 rounded bg-surface border border-border animate-pulse" />
        </div>
      }
    >
      <CompanyPageContent />
    </Suspense>
  );
}
