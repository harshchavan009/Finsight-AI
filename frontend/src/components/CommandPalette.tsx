"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Clock, Compass, Search, Trash2, X } from "lucide-react";
import { searchTickers } from "@/lib/api";
import {
  clearRecentTickers,
  getRecentTickers,
  getRecentTickersServerSnapshot,
  recordRecentTicker,
  subscribeRecentTickers,
} from "@/lib/recentTickers";

const QUICK_TICKERS = [
  { ticker: "AAPL", name: "Apple Inc." },
  { ticker: "MSFT", name: "Microsoft Corp." },
  { ticker: "NVDA", name: "NVIDIA Corp." },
];

const WORKSPACE_ROUTES = [
  { href: "/markets", label: "Market Overview", hint: "US session & benchmarks" },
  { href: "/screener", label: "Equity Screener", hint: "SEC EDGAR discovery" },
  { href: "/compare", label: "Peer Compare", hint: "Up to 5 US equities" },
  { href: "/calendar/earnings", label: "Earnings Calendar", hint: "Actuals & surprises" },
  { href: "/watchlists", label: "Watchlists", hint: "Live SSE stream" },
  { href: "/reports", label: "Reports Library", hint: "Verified briefs & PDF" },
  { href: "/providers", label: "Provider Status", hint: "Keys & plan limits" },
];

type PaletteItem =
  | { kind: "ticker"; ticker: string; name: string; badge: string }
  | { kind: "route"; href: string; label: string; hint: string };

export function CommandPalette({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const recentTickers = useSyncExternalStore(
    subscribeRecentTickers,
    getRecentTickers,
    getRecentTickersServerSnapshot
  );

  const searchQuery = useQuery({
    queryKey: ["cmdk-search", query],
    queryFn: () => searchTickers(query),
    enabled: open && query.trim().length > 0,
  });

  useEffect(() => {
    if (open) {
      const timer = setTimeout(() => inputRef.current?.focus(), 10);
      return () => clearTimeout(timer);
    }
  }, [open]);

  if (!open) return null;

  const handleClose = () => {
    setQuery("");
    setActiveIndex(0);
    onClose();
  };

  const trimmed = query.trim();

  const items: PaletteItem[] =
    trimmed.length > 0
      ? [
          ...(searchQuery.data?.results ?? []).map((r) => ({
            kind: "ticker" as const,
            ticker: r.ticker,
            name: r.name,
            badge: `CIK ${r.cik}`,
          })),
          ...WORKSPACE_ROUTES.filter(
            (rt) =>
              rt.label.toLowerCase().includes(trimmed.toLowerCase()) ||
              rt.href.toLowerCase().includes(trimmed.toLowerCase())
          ).map((rt) => ({
            kind: "route" as const,
            ...rt,
          })),
        ]
      : [
          ...recentTickers.map((t) => ({
            kind: "ticker" as const,
            ticker: t,
            name: "Recent US Equity Workspace",
            badge: "Recent",
          })),
          ...QUICK_TICKERS.filter((q) => !recentTickers.includes(q.ticker)).map((q) => ({
            kind: "ticker" as const,
            ticker: q.ticker,
            name: q.name,
            badge: "Benchmark",
          })),
          ...WORKSPACE_ROUTES.map((rt) => ({
            kind: "route" as const,
            ...rt,
          })),
        ];

  const activateItem = (item: PaletteItem) => {
    if (item.kind === "ticker") {
      recordRecentTicker(item.ticker);
      handleClose();
      router.push(`/company/${encodeURIComponent(item.ticker)}`);
    } else {
      handleClose();
      router.push(item.href);
    }
  };

  const selectRawTicker = (ticker: string) => {
    const clean = ticker.trim().toUpperCase();
    recordRecentTicker(clean);
    handleClose();
    router.push(`/company/${encodeURIComponent(clean)}`);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      handleClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (items.length > 0) setActiveIndex((prev) => (prev + 1) % items.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (items.length > 0) setActiveIndex((prev) => (prev - 1 + items.length) % items.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (items[activeIndex]) {
        activateItem(items[activeIndex]);
      } else if (trimmed.length > 0) {
        selectRawTicker(trimmed);
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 flex items-start justify-center pt-16 sm:pt-20 px-4"
      role="dialog"
      aria-modal="true"
      aria-label="Ticker search command palette"
      onClick={handleClose}
    >
      <div
        className="w-full max-w-xl bg-surface border border-border rounded shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-2 px-3 py-2.5 border-b border-border">
          <Search className="h-4 w-4 text-text-muted shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder="Search US SEC ticker, company name, or workspace route..."
            aria-label="Search ticker or company"
            className="flex-1 bg-transparent text-xs font-mono text-text placeholder:text-text-muted focus:outline-none"
          />
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close command palette"
            className="p-1 rounded text-text-muted hover:text-text hover:bg-surface-elevated"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto divide-y divide-border">
          {trimmed.length === 0 && recentTickers.length > 0 && (
            <div className="px-3 py-1.5 text-[11px] font-medium text-text-muted bg-surface-elevated flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-3 w-3" />
                <span>Recent & Quick Workspaces</span>
              </span>
              <button
                type="button"
                onClick={() => clearRecentTickers()}
                className="inline-flex items-center gap-1 text-[10px] font-mono text-text-muted hover:text-loss"
              >
                <Trash2 className="h-3 w-3" />
                <span>Clear recent</span>
              </button>
            </div>
          )}

          {trimmed.length === 0 && recentTickers.length === 0 && (
            <div className="px-3 py-1.5 text-[11px] font-medium text-text-muted bg-surface-elevated">
              Quick US Equity Workspaces & Modules
            </div>
          )}

          {searchQuery.isLoading && trimmed.length > 0 && (
            <div className="p-4 text-xs text-text-muted font-mono">Searching SEC EDGAR index...</div>
          )}

          {searchQuery.data?.notice && (
            <div className="p-4 text-xs text-warn">{searchQuery.data.notice}</div>
          )}

          {items.map((item, idx) => {
            const selected = idx === activeIndex;
            if (item.kind === "ticker") {
              return (
                <button
                  key={`ticker-${item.ticker}-${item.badge}`}
                  type="button"
                  onClick={() => activateItem(item)}
                  onMouseEnter={() => setActiveIndex(idx)}
                  className={`w-full px-3 py-2.5 flex items-center justify-between text-left text-xs transition-colors ${
                    selected ? "bg-surface-elevated text-text" : "hover:bg-surface-elevated/50"
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="font-mono font-semibold w-16 shrink-0 text-accent">
                      {item.ticker}
                    </span>
                    <span className="truncate text-text">{item.name}</span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] font-mono text-text-muted shrink-0">
                    <span>{item.badge}</span>
                    <ArrowRight className="h-3 w-3" />
                  </div>
                </button>
              );
            }

            return (
              <button
                key={`route-${item.href}`}
                type="button"
                onClick={() => activateItem(item)}
                onMouseEnter={() => setActiveIndex(idx)}
                className={`w-full px-3 py-2 flex items-center justify-between text-left text-xs transition-colors ${
                  selected ? "bg-surface-elevated text-text" : "hover:bg-surface-elevated/50"
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Compass className="h-3.5 w-3.5 text-text-muted shrink-0" />
                  <span className="font-medium text-text">{item.label}</span>
                  <span className="text-[11px] text-text-muted truncate">{item.hint}</span>
                </div>
                <span className="font-mono text-[10px] text-text-muted shrink-0">{item.href}</span>
              </button>
            );
          })}
        </div>

        <div className="px-3 py-2 border-t border-border bg-bg flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-text-muted">
          <span>Up/Down select | Enter open | Esc close</span>
          <span>Scope: US SEC-listed equities</span>
        </div>
      </div>
    </div>
  );
}
