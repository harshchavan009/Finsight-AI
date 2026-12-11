"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CalendarClock, Clock } from "lucide-react";
import { DataStateError } from "@/components/DataStateError";
import { fetchEconomicCalendar, fetchMarketStatus } from "@/lib/api";

export default function EconomicCalendarPage() {
  const marketQuery = useQuery({
    queryKey: ["market-status"],
    queryFn: fetchMarketStatus,
  });

  const ecoQuery = useQuery({
    queryKey: ["economic-calendar"],
    queryFn: fetchEconomicCalendar,
  });

  const releases = ecoQuery.data?.releases ?? [];
  const macro = ecoQuery.data?.macro_indicators ?? [];
  const fredNotice = ecoQuery.data?.fred_notice;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <div className="font-mono text-[11px] uppercase tracking-wider text-text-muted">
            Federal Reserve Economic Data (FRED)
          </div>
          <h1 className="font-serif text-3xl font-semibold tracking-tight text-text">
            Economic Calendar & Macro Series
          </h1>
          <p className="text-xs text-text-muted mt-1">
            Live US market session clock paired with Federal Reserve Economic Data release schedule and macro indicators.
          </p>
        </div>

        <Link
          href="/calendar/earnings"
          className="px-3 py-1.5 text-xs font-medium rounded border border-border bg-surface hover:bg-surface-elevated"
        >
          View Earnings Calendar
        </Link>
      </header>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section className="p-5 rounded border border-border bg-surface space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <Clock className="h-4 w-4 text-accent" />
            <span>US Market Clock</span>
          </div>
          {marketQuery.isLoading ? (
            <div className="h-12 rounded bg-surface-elevated animate-pulse" />
          ) : marketQuery.isError ? (
            <DataStateError error={marketQuery.error} onRetry={() => marketQuery.refetch()} />
          ) : marketQuery.data ? (
            <div className="space-y-1 font-mono text-xs">
              <div className="text-lg font-semibold">{marketQuery.data.session}</div>
              <div className="text-text-muted">
                {marketQuery.data.eastern_time} | {marketQuery.data.market}
              </div>
            </div>
          ) : null}
        </section>

        <section className="p-5 rounded border border-border bg-surface space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <CalendarClock className="h-4 w-4 text-accent" />
            <span>FRED Release Dates & Macro Strip</span>
          </div>
          {ecoQuery.isLoading ? (
            <div className="h-24 rounded bg-surface-elevated animate-pulse" />
          ) : ecoQuery.isError ? (
            <DataStateError error={ecoQuery.error} onRetry={() => ecoQuery.refetch()} />
          ) : macro.length > 0 || releases.length > 0 ? (
            <div className="space-y-3 text-xs">
              {macro.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {macro.map((pt) => (
                    <div
                      key={pt.series_id}
                      className="flex items-center justify-between px-3 py-2 rounded border border-border bg-bg"
                    >
                      <div>
                        <div className="font-medium text-text">{pt.label}</div>
                        <div className="font-mono text-[10px] text-text-muted">
                          {pt.series_id} | {pt.observation_date}
                        </div>
                      </div>
                      <div className="font-mono font-semibold tabular-nums">
                        {pt.value !== null ? `${pt.value.toFixed(2)} ${pt.unit}` : "n/a"}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {releases.length > 0 && (
                <div className="divide-y divide-border rounded border border-border bg-bg">
                  {releases.map((rel, i) => (
                    <div
                      key={`${rel.release_id}-${i}`}
                      className="px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <span className="font-medium">{rel.release_name}</span>
                      <span className="font-mono text-[11px] text-text-muted">{rel.date}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2 text-xs">
              <div className="flex items-start gap-2 text-warn">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>
                  {fredNotice?.message ||
                    "FRED_API_KEY is not configured. FinSight AI never displays static or fabricated macro release calendars."}
                </span>
              </div>
              <Link href="/providers" className="text-accent hover:underline font-medium inline-block">
                Inspect Provider Capabilities
              </Link>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
