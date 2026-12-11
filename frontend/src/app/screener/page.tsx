"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpDown,
  BookmarkPlus,
  Download,
  Filter,
  Plus,
  RotateCcw,
  Search,
  Trash2,
} from "lucide-react";
import { DataStateError } from "@/components/DataStateError";
import {
  createSavedScreen,
  deleteSavedScreen,
  fetchSavedScreens,
  fetchScreenerResults,
  fetchSessionStatus,
  ScreenerRow,
  searchTickers,
} from "@/lib/api";
import { formatCompactCurrency } from "@/lib/format";

type SortKey =
  | "ticker"
  | "revenue_growth_yoy"
  | "gross_margin"
  | "operating_margin"
  | "net_margin"
  | "debt_to_equity"
  | "roe_average_equity"
  | "free_cash_flow";

const PRESET_ADDITIONS = ["AMZN", "GOOGL", "META", "JPM", "V"];

function parseOptNum(raw: string): number | null {
  const cleaned = raw.trim();
  if (!cleaned) return null;
  const val = Number(cleaned);
  return Number.isFinite(val) ? val : null;
}

export default function ScreenerPage() {
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [universe, setUniverse] = useState<string[]>(["AAPL", "MSFT", "NVDA"]);
  const [sectorFilter, setSectorFilter] = useState("");
  const [minRevGrowth, setMinRevGrowth] = useState("");
  const [minGrossMargin, setMinGrossMargin] = useState("");
  const [minOpMargin, setMinOpMargin] = useState("");
  const [minNetMargin, setMinNetMargin] = useState("");
  const [maxDebtEquity, setMaxDebtEquity] = useState("");
  const [minRoe, setMinRoe] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("operating_margin");
  const [sortDesc, setSortDesc] = useState(true);
  const [screenName, setScreenName] = useState("");

  const sessionQuery = useQuery({
    queryKey: ["auth-session"],
    queryFn: fetchSessionStatus,
  });
  const user = sessionQuery.data?.user ?? null;

  const savedScreensQuery = useQuery({
    queryKey: ["saved-screens"],
    queryFn: fetchSavedScreens,
    enabled: Boolean(user),
  });

  const searchQuery = useQuery({
    queryKey: ["screener-search", query],
    queryFn: () => searchTickers(query),
    enabled: query.trim().length > 0,
  });

  const filterPayload = useMemo(
    () => ({
      tickers: universe,
      sector_q: sectorFilter,
      min_rev_growth: parseOptNum(minRevGrowth),
      min_gross_margin: parseOptNum(minGrossMargin),
      min_op_margin: parseOptNum(minOpMargin),
      min_net_margin: parseOptNum(minNetMargin),
      max_debt_equity: parseOptNum(maxDebtEquity),
      min_roe: parseOptNum(minRoe),
    }),
    [
      universe,
      sectorFilter,
      minRevGrowth,
      minGrossMargin,
      minOpMargin,
      minNetMargin,
      maxDebtEquity,
      minRoe,
    ]
  );

  const screenerQuery = useQuery({
    queryKey: ["screener-results", filterPayload],
    queryFn: () => fetchScreenerResults(filterPayload),
    enabled: universe.length > 0,
  });

  const saveScreenMutation = useMutation({
    mutationFn: () =>
      createSavedScreen({
        name: screenName.trim(),
        tickers: universe,
        filters: {
          sectorFilter,
          minRevGrowth,
          minGrossMargin,
          minOpMargin,
          minNetMargin,
          maxDebtEquity,
          minRoe,
        },
      }),
    onSuccess: () => {
      setScreenName("");
      queryClient.invalidateQueries({ queryKey: ["saved-screens"] });
    },
  });

  const deleteScreenMutation = useMutation({
    mutationFn: deleteSavedScreen,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["saved-screens"] });
    },
  });

  const sortedRows = useMemo(() => {
    const rows = [...(screenerQuery.data?.rows ?? [])];
    rows.sort((a: ScreenerRow, b: ScreenerRow) => {
      if (sortKey === "ticker") {
        return sortDesc ? b.ticker.localeCompare(a.ticker) : a.ticker.localeCompare(b.ticker);
      }
      const av = a[sortKey];
      const bv = b[sortKey];
      if (av === null && bv === null) return 0;
      if (av === null) return 1;
      if (bv === null) return -1;
      return sortDesc ? bv - av : av - bv;
    });
    return rows;
  }, [screenerQuery.data, sortKey, sortDesc]);

  const addTicker = (sym: string) => {
    const clean = sym.trim().toUpperCase();
    if (!clean || universe.includes(clean) || universe.length >= 15) return;
    setUniverse((prev) => [...prev, clean]);
  };

  const resetFilters = () => {
    setSectorFilter("");
    setMinRevGrowth("");
    setMinGrossMargin("");
    setMinOpMargin("");
    setMinNetMargin("");
    setMaxDebtEquity("");
    setMinRoe("");
  };

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDesc((d) => !d);
    } else {
      setSortKey(key);
      setSortDesc(true);
    }
  };

  const exportCsv = () => {
    const header = [
      "Ticker",
      "Company",
      "SIC",
      "FiscalPeriod",
      "RevenueGrowthPct",
      "GrossMarginPct",
      "OperatingMarginPct",
      "NetMarginPct",
      "DebtToEquity",
      "ROEPct",
      "FreeCashFlowUSD",
      "Source",
    ].join(",");
    const lines = sortedRows.map((r) =>
      [
        r.ticker,
        `"${r.name.replace(/"/g, '""')}"`,
        `"${(r.sic_description || "").replace(/"/g, '""')}"`,
        r.fiscal_period || "",
        r.revenue_growth_yoy ?? "",
        r.gross_margin ?? "",
        r.operating_margin ?? "",
        r.net_margin ?? "",
        r.debt_to_equity ?? "",
        r.roe_average_equity ?? "",
        r.free_cash_flow ?? "",
        r.source,
      ].join(",")
    );
    const blob = new Blob([[header, ...lines].join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", "finsight-us-equities-screen.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <div className="font-mono text-[11px] uppercase tracking-wider text-text-muted">
            Deterministic Python Screening over SEC EDGAR XBRL Filings
          </div>
          <h1 className="font-serif text-3xl font-semibold tracking-tight text-text">
            US Equity Screener
          </h1>
          <p className="text-xs text-text-muted mt-1">
            Filter up to 15 US SEC-listed tickers on verified growth, profitability, leverage, and sector SIC descriptors.
          </p>
        </div>

        <button
          type="button"
          onClick={exportCsv}
          disabled={sortedRows.length === 0}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded border border-border bg-surface hover:bg-surface-elevated disabled:opacity-50"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Export CSV ({sortedRows.length})</span>
        </button>
      </header>

      {/* Universe Builder & Quantitative Filters */}
      <section className="p-4 rounded border border-border bg-surface space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Search className="h-3.5 w-3.5 text-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search US SEC ticker or company name to add..."
              aria-label="Search ticker to add to screener"
              className="w-full pl-8 pr-3 py-2 text-xs font-mono bg-bg border border-border rounded"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-mono text-text-muted mr-1">Expand universe:</span>
            {PRESET_ADDITIONS.map((sym) => {
              const active = universe.includes(sym);
              return (
                <button
                  key={sym}
                  type="button"
                  disabled={active}
                  onClick={() => addTicker(sym)}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono rounded border border-border bg-bg hover:border-accent disabled:opacity-40"
                >
                  <Plus className="h-3 w-3 text-accent" />
                  <span>{sym}</span>
                </button>
              );
            })}
          </div>
        </div>

        {query.trim().length > 0 && searchQuery.data && (
          <div className="flex flex-wrap gap-2">
            {searchQuery.data.results.slice(0, 6).map((item) => (
              <button
                key={item.ticker}
                type="button"
                onClick={() => addTicker(item.ticker)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-mono rounded border border-border bg-surface-elevated hover:border-accent"
              >
                <Plus className="h-3 w-3 text-accent" />
                <span>{item.ticker}</span>
                <span className="text-text-muted font-sans truncate max-w-[140px]">
                  {item.name}
                </span>
              </button>
            ))}
          </div>
        )}

        {/* Quantitative Filters */}
        <div className="pt-3 border-t border-border space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-semibold">
              <Filter className="h-3.5 w-3.5 text-accent" />
              <span>Filter Criteria</span>
            </div>
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 text-[11px] font-mono text-text-muted hover:text-text"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset Filters</span>
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 text-xs">
            <input
              type="text"
              value={sectorFilter}
              onChange={(e) => setSectorFilter(e.target.value)}
              placeholder="Sector / SIC keyword"
              aria-label="Filter by sector or SIC keyword"
              className="px-2.5 py-1.5 bg-bg border border-border rounded"
            />
            <input
              type="number"
              step="0.5"
              value={minRevGrowth}
              onChange={(e) => setMinRevGrowth(e.target.value)}
              placeholder="Min Rev Gr %"
              aria-label="Minimum revenue growth percent"
              className="px-2.5 py-1.5 font-mono bg-bg border border-border rounded"
            />
            <input
              type="number"
              step="1"
              value={minGrossMargin}
              onChange={(e) => setMinGrossMargin(e.target.value)}
              placeholder="Min Gross %"
              aria-label="Minimum gross margin percent"
              className="px-2.5 py-1.5 font-mono bg-bg border border-border rounded"
            />
            <input
              type="number"
              step="1"
              value={minOpMargin}
              onChange={(e) => setMinOpMargin(e.target.value)}
              placeholder="Min Op %"
              aria-label="Minimum operating margin percent"
              className="px-2.5 py-1.5 font-mono bg-bg border border-border rounded"
            />
            <input
              type="number"
              step="1"
              value={minNetMargin}
              onChange={(e) => setMinNetMargin(e.target.value)}
              placeholder="Min Net %"
              aria-label="Minimum net margin percent"
              className="px-2.5 py-1.5 font-mono bg-bg border border-border rounded"
            />
            <input
              type="number"
              step="0.1"
              value={maxDebtEquity}
              onChange={(e) => setMaxDebtEquity(e.target.value)}
              placeholder="Max D/E"
              aria-label="Maximum debt to equity"
              className="px-2.5 py-1.5 font-mono bg-bg border border-border rounded"
            />
            <input
              type="number"
              step="1"
              value={minRoe}
              onChange={(e) => setMinRoe(e.target.value)}
              placeholder="Min ROE %"
              aria-label="Minimum ROE percent"
              className="px-2.5 py-1.5 font-mono bg-bg border border-border rounded"
            />
          </div>
        </div>
      </section>

      {/* Screener Results Table */}
      {screenerQuery.isError ? (
        <DataStateError
          title="Screener Error"
          error={screenerQuery.error}
          onRetry={() => screenerQuery.refetch()}
        />
      ) : screenerQuery.isLoading ? (
        <div className="h-44 rounded border border-border bg-surface animate-pulse" />
      ) : (
        <section className="rounded border border-border bg-surface overflow-x-auto">
          <div className="px-4 py-2 border-b border-border bg-surface-elevated/50 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-text-muted">
            <span>
              Matched {screenerQuery.data?.matched_count ?? 0} of{" "}
              {screenerQuery.data?.universe_count ?? 0} US equities
            </span>
            <span>Source: SEC EDGAR XBRL</span>
          </div>
          <table className="w-full text-xs">
            <thead className="bg-surface-elevated border-b border-border text-[11px] font-mono uppercase text-text-muted">
              <tr>
                <th className="text-left px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => toggleSort("ticker")}
                    className="inline-flex items-center gap-1 hover:text-text"
                  >
                    <span>Ticker</span>
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="text-left px-3 py-2.5">Company / SIC</th>
                <th className="text-right px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => toggleSort("revenue_growth_yoy")}
                    className="inline-flex items-center gap-1 hover:text-text"
                  >
                    <span>Rev Gr</span>
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="text-right px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => toggleSort("gross_margin")}
                    className="inline-flex items-center gap-1 hover:text-text"
                  >
                    <span>Gross %</span>
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="text-right px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => toggleSort("operating_margin")}
                    className="inline-flex items-center gap-1 hover:text-text"
                  >
                    <span>Op %</span>
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="text-right px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => toggleSort("net_margin")}
                    className="inline-flex items-center gap-1 hover:text-text"
                  >
                    <span>Net %</span>
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="text-right px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => toggleSort("debt_to_equity")}
                    className="inline-flex items-center gap-1 hover:text-text"
                  >
                    <span>D/E</span>
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="text-right px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => toggleSort("free_cash_flow")}
                    className="inline-flex items-center gap-1 hover:text-text"
                  >
                    <span>FCF</span>
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="text-right px-3 py-2.5">Remove</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {sortedRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-6 text-center text-text-muted">
                    No US equities match the active filter thresholds. Relax criteria or add tickers above.
                  </td>
                </tr>
              ) : (
                sortedRows.map((row) => (
                  <tr key={row.ticker} className="hover:bg-surface-elevated/40">
                    <td className="px-3 py-2.5 font-mono font-semibold text-accent">
                      <Link
                        href={`/company/${encodeURIComponent(row.ticker)}`}
                        className="hover:underline"
                      >
                        {row.ticker}
                      </Link>
                    </td>
                    <td className="px-3 py-2.5 max-w-[220px]">
                      <div className="truncate font-medium">{row.name}</div>
                      <div className="text-[10px] text-text-muted truncate">
                        {row.sic_description || row.fiscal_period || "US SEC Registrant"}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {row.revenue_growth_yoy === null
                        ? "n/a"
                        : `${row.revenue_growth_yoy >= 0 ? "+" : ""}${row.revenue_growth_yoy.toFixed(2)}%`}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {row.gross_margin === null ? "n/a" : `${row.gross_margin.toFixed(2)}%`}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {row.operating_margin === null ? "n/a" : `${row.operating_margin.toFixed(2)}%`}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {row.net_margin === null ? "n/a" : `${row.net_margin.toFixed(2)}%`}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {row.debt_to_equity === null ? "n/a" : row.debt_to_equity.toFixed(2)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {row.free_cash_flow === null
                        ? "n/a"
                        : formatCompactCurrency(row.free_cash_flow, "USD")}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => setUniverse((u) => u.filter((t) => t !== row.ticker))}
                        aria-label={`Remove ${row.ticker} from screener`}
                        className="p-1 text-text-muted hover:text-loss"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </section>
      )}

      {/* Saved Screens Workbench */}
      <section className="p-4 rounded border border-border bg-surface space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-semibold">Persisted User Screens</div>
          {!user && (
            <Link href="/login" className="text-accent hover:underline font-medium">
              Sign in to save screens
            </Link>
          )}
        </div>

        {user ? (
          <div className="space-y-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (screenName.trim()) saveScreenMutation.mutate();
              }}
              className="flex flex-wrap items-center gap-2"
            >
              <input
                type="text"
                value={screenName}
                onChange={(e) => setScreenName(e.target.value)}
                placeholder="Name current screen (e.g. High Margin Tech)"
                aria-label="Saved screen name"
                className="flex-1 min-w-[200px] px-2.5 py-1.5 bg-bg border border-border rounded"
                required
              />
              <button
                type="submit"
                disabled={saveScreenMutation.isPending}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium rounded border border-border bg-accent-solid text-white"
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                <span>Save Screen</span>
              </button>
            </form>

            {(savedScreensQuery.data ?? []).length > 0 && (
              <div className="flex flex-wrap gap-2">
                {(savedScreensQuery.data ?? []).map((sc) => (
                  <div
                    key={sc.id}
                    className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded border border-border bg-bg"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (sc.tickers.length > 0) setUniverse(sc.tickers);
                        const f = sc.filters as Record<string, string>;
                        setSectorFilter(f.sectorFilter || "");
                        setMinRevGrowth(f.minRevGrowth || "");
                        setMinGrossMargin(f.minGrossMargin || "");
                        setMinOpMargin(f.minOpMargin || "");
                        setMinNetMargin(f.minNetMargin || "");
                        setMaxDebtEquity(f.maxDebtEquity || "");
                        setMinRoe(f.minRoe || "");
                      }}
                      className="font-medium text-accent hover:underline"
                    >
                      {sc.name}
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteScreenMutation.mutate(sc.id)}
                      aria-label={`Delete saved screen ${sc.name}`}
                      className="text-text-muted hover:text-loss"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <p className="text-text-muted">
            Sign in to save filter configurations and ticker sets directly to PostgreSQL.
          </p>
        )}
      </section>
    </div>
  );
}
