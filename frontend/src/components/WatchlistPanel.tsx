"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDownRight,
  ArrowUpRight,
  Plus,
  Radio,
  Trash2,
} from "lucide-react";
import { DataStateError } from "@/components/DataStateError";
import {
  addWatchlistItem,
  fetchWatchlist,
  getQuoteStreamUrl,
  NormalizedQuote,
  ProviderNotice,
  removeWatchlistItem,
} from "@/lib/api";
import { formatSignedDelta } from "@/lib/format";

interface LiveStreamMap {
  [ticker: string]: {
    quote: NormalizedQuote | null;
    notice: ProviderNotice | null;
    updatedAt: string;
  };
}

export function WatchlistPanel() {
  const queryClient = useQueryClient();
  const [tickerInput, setTickerInput] = useState("");
  const [streamMap, setStreamMap] = useState<LiveStreamMap>({});
  const [sseConnected, setSseConnected] = useState(false);
  const [quoteProviderConfigured, setQuoteProviderConfigured] = useState<boolean | null>(null);

  const watchlistQuery = useQuery({
    queryKey: ["watchlist"],
    queryFn: fetchWatchlist,
  });

  const addMutation = useMutation({
    mutationFn: (ticker: string) => addWatchlistItem(ticker),
    onSuccess: () => {
      setTickerInput("");
      queryClient.invalidateQueries({ queryKey: ["watchlist"] });
    },
  });

  const removeMutation = useMutation({
    mutationFn: removeWatchlistItem,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["watchlist"] });
    },
  });

  const tickerKey = useMemo(() => {
    const list = watchlistQuery.data?.items.map((i) => i.ticker) ?? [];
    return list.join(",");
  }, [watchlistQuery.data]);

  useEffect(() => {
    const tickers = tickerKey ? tickerKey.split(",").filter(Boolean) : [];
    const es = new EventSource(getQuoteStreamUrl(tickers));

    es.onopen = () => setSseConnected(true);
    es.onerror = () => setSseConnected(false);
    es.addEventListener("quotes", (event) => {
      try {
        const parsed = JSON.parse((event as MessageEvent).data) as {
          as_of: string;
          quote_provider_configured?: boolean;
          updates: Array<{
            ticker: string;
            quote: NormalizedQuote | null;
            notice: ProviderNotice | null;
          }>;
        };
        setSseConnected(true);
        if (typeof parsed.quote_provider_configured === "boolean") {
          setQuoteProviderConfigured(parsed.quote_provider_configured);
        }
        setStreamMap((prev) => {
          const next = { ...prev };
          for (const u of parsed.updates) {
            next[u.ticker] = {
              quote: u.quote,
              notice: u.notice,
              updatedAt: parsed.as_of,
            };
          }
          return next;
        });
      } catch {
        // Ignore malformed frame
      }
    });

    return () => {
      es.close();
      setSseConnected(false);
    };
  }, [tickerKey]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = tickerInput.trim().toUpperCase();
    if (cleaned) addMutation.mutate(cleaned);
  };

  const sseLabel = !sseConnected
    ? "SSE CONNECTING"
    : quoteProviderConfigured === false
      ? "SSE ACTIVE (NO QUOTE KEY)"
      : "SSE LIVE";

  return (
    <div
      data-testid="watchlist-panel"
      className="h-full flex flex-col bg-surface border-l border-border"
    >
      <div className="px-3 py-2.5 border-b border-border flex items-center justify-between gap-2">
        <div className="text-xs font-semibold tracking-tight">Watchlist</div>
        <div
          data-testid="sse-status-badge"
          className="inline-flex items-center gap-1 text-[10px] font-mono text-text-muted"
          title="Server-Sent Events live quote stream"
        >
          <Radio
            className={`h-3 w-3 ${
              sseConnected
                ? quoteProviderConfigured === false
                  ? "text-warn"
                  : "text-gain"
                : "text-text-muted"
            }`}
          />
          <span>{sseLabel}</span>
        </div>
      </div>

      <form onSubmit={handleAdd} className="p-2 border-b border-border flex items-center gap-1.5">
        <input
          type="text"
          value={tickerInput}
          onChange={(e) => setTickerInput(e.target.value)}
          placeholder="Add US ticker..."
          aria-label="Add ticker to watchlist"
          className="flex-1 min-w-0 px-2 py-1.5 text-xs font-mono bg-bg border border-border rounded focus:outline-none focus:border-accent"
        />
        <button
          type="submit"
          disabled={addMutation.isPending}
          aria-label="Add to watchlist"
          className="px-2 py-1.5 text-xs rounded border border-border bg-surface-elevated hover:bg-bg disabled:opacity-50"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </form>

      {addMutation.isError && (
        <div className="p-2 border-b border-border">
          <DataStateError error={addMutation.error} />
        </div>
      )}

      <div className="flex-1 overflow-y-auto divide-y divide-border">
        {watchlistQuery.isLoading ? (
          <div className="p-3 space-y-2">
            <div className="h-12 rounded bg-surface-elevated animate-pulse" />
            <div className="h-12 rounded bg-surface-elevated animate-pulse" />
          </div>
        ) : watchlistQuery.isError ? (
          <div className="p-3">
            <DataStateError
              title="Watchlist"
              error={watchlistQuery.error}
              onRetry={() => watchlistQuery.refetch()}
            />
          </div>
        ) : watchlistQuery.data && watchlistQuery.data.items.length === 0 ? (
          <div className="p-4 text-xs text-text-muted space-y-2">
            <div>Your watchlist is empty.</div>
            <div>Add AAPL, MSFT, or NVDA above to monitor live status and filings.</div>
          </div>
        ) : (
          watchlistQuery.data?.items.map((item) => {
            const live = streamMap[item.ticker];
            const quote = live ? live.quote : item.quote;
            const notice = live ? live.notice : item.quote_notice;
            const delta = quote?.change_percent ?? null;
            const isGain = delta !== null && delta >= 0;

            return (
              <div
                key={item.ticker}
                className="px-3 py-2.5 hover:bg-surface-elevated/50 transition-colors flex items-start justify-between gap-2"
              >
                <Link
                  href={`/company/${encodeURIComponent(item.ticker)}`}
                  className="flex-1 min-w-0 block"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-mono font-semibold text-text">
                      {item.ticker}
                    </span>
                    {quote ? (
                      <span className="text-xs font-mono font-medium tabular-nums">
                        ${quote.price.toFixed(2)}
                      </span>
                    ) : (
                      <span className="text-[10px] font-mono text-warn">quote n/a</span>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-0.5">
                    <span className="text-[11px] text-text-muted truncate">
                      {item.name || (item.cik ? `CIK ${item.cik}` : "US Listed")}
                    </span>
                    {quote && delta !== null ? (
                      <span
                        className={`inline-flex items-center gap-0.5 text-[11px] font-mono tabular-nums ${
                          isGain ? "text-gain" : "text-loss"
                        }`}
                      >
                        {isGain ? (
                          <ArrowUpRight className="h-3 w-3" />
                        ) : (
                          <ArrowDownRight className="h-3 w-3" />
                        )}
                        {formatSignedDelta(delta, "%")}
                      </span>
                    ) : notice ? (
                      <span className="text-[10px] font-mono text-text-muted truncate max-w-[110px]">
                        {notice.provider}
                      </span>
                    ) : null}
                  </div>
                  {item.note && (
                    <div className="mt-1 text-[10px] text-text-muted truncate border-l-2 border-accent/50 pl-1.5">
                      {item.note}
                    </div>
                  )}
                </Link>
                <button
                  type="button"
                  onClick={() => removeMutation.mutate(item.ticker)}
                  aria-label={`Remove ${item.ticker} from watchlist`}
                  className="p-1 rounded text-text-muted hover:text-loss hover:bg-bg shrink-0"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
