"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Search, X } from "lucide-react";
import { searchTickers } from "@/lib/api";

const QUICK_TICKERS = [
  { ticker: "AAPL", name: "Apple Inc." },
  { ticker: "MSFT", name: "Microsoft Corp." },
  { ticker: "NVDA", name: "NVIDIA Corp." },
];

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

  const items =
    query.trim().length > 0
      ? searchQuery.data?.results ?? []
      : QUICK_TICKERS.map((q) => ({
          ticker: q.ticker,
          cik: "",
          name: q.name,
          exchange: "US",
          source: "sec_edgar",
        }));

  const selectTicker = (ticker: string) => {
    handleClose();
    router.push(`/company/${encodeURIComponent(ticker)}`);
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
        selectTicker(items[activeIndex].ticker);
      } else if (query.trim().length > 0) {
        selectTicker(query.trim().toUpperCase());
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 flex items-start justify-center pt-20 px-4"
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
            placeholder="Search US SEC-listed ticker or company (e.g. AAPL, MSFT, NVDA)..."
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

        <div className="max-h-80 overflow-y-auto divide-y divide-border">
          {query.trim().length === 0 && (
            <div className="px-3 py-1.5 text-[11px] font-medium text-text-muted bg-surface-elevated">
              Quick US Equity Workspaces
            </div>
          )}

          {searchQuery.isLoading && query.trim().length > 0 && (
            <div className="p-4 text-xs text-text-muted font-mono">Searching SEC EDGAR index...</div>
          )}

          {searchQuery.data?.notice && (
            <div className="p-4 text-xs text-warn">{searchQuery.data.notice}</div>
          )}

          {items.map((item, idx) => (
            <button
              key={item.ticker}
              type="button"
              onClick={() => selectTicker(item.ticker)}
              onMouseEnter={() => setActiveIndex(idx)}
              className={`w-full px-3 py-2.5 flex items-center justify-between text-left text-xs transition-colors ${
                idx === activeIndex ? "bg-surface-elevated text-text" : "hover:bg-surface-elevated/50"
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="font-mono font-semibold w-16 shrink-0 text-accent">
                  {item.ticker}
                </span>
                <span className="truncate text-text">{item.name}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0 text-[11px] font-mono text-text-muted">
                {item.cik && <span>CIK {item.cik}</span>}
                <ArrowRight className="h-3.5 w-3.5" />
              </div>
            </button>
          ))}
        </div>

        <div className="px-3 py-2 border-t border-border bg-surface-elevated flex items-center justify-between text-[11px] text-text-muted font-mono">
          <span>Arrows to navigate, Enter to open</span>
          <span>Esc to close</span>
        </div>
      </div>
    </div>
  );
}
