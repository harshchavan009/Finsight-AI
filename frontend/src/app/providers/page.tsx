"use client";

import { ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { DataStateError } from "@/components/DataStateError";
import {
  CapabilityState,
  fetchHealth,
  fetchProviderStatus,
  triggerProviderProbe,
} from "@/lib/api";

function StatusBadge({ status }: { status: CapabilityState }) {
  const styles: Record<CapabilityState, string> = {
    available: "text-gain border-gain/40 bg-gain/10",
    not_configured: "text-warn border-warn/40 bg-warn/10",
    unavailable: "text-loss border-loss/40 bg-loss/10",
    rate_limited: "text-warn border-warn/40 bg-warn/10",
    error: "text-loss border-loss/40 bg-loss/10",
  };

  const icons: Record<CapabilityState, ReactNode> = {
    available: <CheckCircle2 className="h-3 w-3" />,
    not_configured: <AlertTriangle className="h-3 w-3" />,
    unavailable: <XCircle className="h-3 w-3" />,
    rate_limited: <ShieldAlert className="h-3 w-3" />,
    error: <XCircle className="h-3 w-3" />,
  };

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono rounded border ${styles[status]}`}
    >
      {icons[status]}
      <span>{status}</span>
    </span>
  );
}

export default function ProvidersPage() {
  const queryClient = useQueryClient();

  const healthQuery = useQuery({
    queryKey: ["health"],
    queryFn: fetchHealth,
    refetchInterval: 30_000,
  });

  const providersQuery = useQuery({
    queryKey: ["providers-status"],
    queryFn: fetchProviderStatus,
  });

  const probeMutation = useMutation({
    mutationFn: triggerProviderProbe,
    onSuccess: (data) => {
      queryClient.setQueryData(["providers-status"], data);
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-2xl font-semibold tracking-tight">
            Provider Status & Endpoint Capabilities
          </h1>
          <p className="text-xs text-text-muted mt-1">
            Live startup and on-demand capability detection across SEC EDGAR, market data feeds, database, cache, and LLM configuration.
          </p>
        </div>

        <button
          type="button"
          onClick={() => probeMutation.mutate()}
          disabled={probeMutation.isPending}
          className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded border border-border bg-accent-solid text-white hover:opacity-90 disabled:opacity-50 transition-opacity"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${probeMutation.isPending ? "animate-spin" : ""}`} />
          <span>{probeMutation.isPending ? "Probing Providers..." : "Re-run Capability Probe"}</span>
        </button>
      </div>

      {probeMutation.isError && (
        <div className="p-3 rounded border border-warn/40 bg-warn/10 text-xs text-warn">
          Capability probe trigger requires administrator sign-in:{" "}
          {(probeMutation.error as Error).message}.{" "}
          <a href="/login" className="underline font-medium">
            Sign in at /login
          </a>
          .
        </div>
      )}

      {/* Infrastructure Health */}
      <section className="bg-surface border border-border rounded p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-medium">
            <Database className="h-4 w-4 text-accent" />
            <span>Infrastructure Health</span>
          </div>
          {healthQuery.data && (
            <span className="text-[11px] font-mono text-text-muted tabular-nums">
              as of {new Date(healthQuery.data.timestamp).toISOString()}
            </span>
          )}
        </div>

        {healthQuery.isLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="h-16 rounded bg-surface-elevated animate-pulse" />
            <div className="h-16 rounded bg-surface-elevated animate-pulse" />
            <div className="h-16 rounded bg-surface-elevated animate-pulse" />
          </div>
        ) : healthQuery.isError ? (
          <DataStateError
            title="Backend Health"
            error={healthQuery.error}
            onRetry={() => healthQuery.refetch()}
          />
        ) : healthQuery.data ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="p-3 rounded border border-border bg-bg space-y-1">
              <div className="text-text-muted">API Status</div>
              <div className="font-mono font-medium uppercase">
                {healthQuery.data.status} ({healthQuery.data.environment})
              </div>
              <div className="text-[11px] text-text-muted font-mono">
                debug={String(healthQuery.data.debug)}
              </div>
            </div>
            <div className="p-3 rounded border border-border bg-bg space-y-1">
              <div className="text-text-muted">PostgreSQL + pgvector</div>
              <div
                className={`font-mono font-medium ${
                  healthQuery.data.postgres.ok ? "text-gain" : "text-loss"
                }`}
              >
                {healthQuery.data.postgres.ok ? "CONNECTED" : "UNAVAILABLE"} | pgvector:{" "}
                {healthQuery.data.postgres.has_pgvector ? "ENABLED" : "MISSING"}
              </div>
              {healthQuery.data.postgres.detail && (
                <div className="text-[11px] text-loss break-all">
                  {healthQuery.data.postgres.detail}
                </div>
              )}
            </div>
            <div className="p-3 rounded border border-border bg-bg space-y-1">
              <div className="text-text-muted">Redis Cache & Rate Limiter</div>
              <div
                className={`font-mono font-medium ${
                  healthQuery.data.redis.ok ? "text-gain" : "text-loss"
                }`}
              >
                {healthQuery.data.redis.ok ? "CONNECTED" : "UNAVAILABLE"}
              </div>
              {healthQuery.data.redis.detail && (
                <div className="text-[11px] text-loss break-all">
                  {healthQuery.data.redis.detail}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </section>

      {/* Provider Cards */}
      {providersQuery.isLoading ? (
        <div className="space-y-4">
          <div className="h-44 rounded bg-surface border border-border animate-pulse" />
          <div className="h-44 rounded bg-surface border border-border animate-pulse" />
        </div>
      ) : providersQuery.isError ? (
        <DataStateError
          title="Provider Capabilities"
          error={providersQuery.error}
          onRetry={() => providersQuery.refetch()}
        />
      ) : providersQuery.data ? (
        <div className="space-y-4">
          {providersQuery.data.providers.map((provider) => (
            <section
              key={provider.provider_id}
              className="bg-surface border border-border rounded overflow-hidden"
            >
              <div className="p-4 border-b border-border flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-semibold">{provider.name}</h2>
                    <span className="px-2 py-0.5 text-[11px] font-mono rounded border border-border bg-surface-elevated text-text-muted">
                      {provider.category}
                    </span>
                    <span
                      className={`px-2 py-0.5 text-[11px] font-mono rounded border ${
                        provider.circuit_state === "closed"
                          ? "border-gain/40 text-gain bg-gain/10"
                          : "border-loss/40 text-loss bg-loss/10"
                      }`}
                    >
                      circuit: {provider.circuit_state}
                    </span>
                  </div>
                  <div className="text-xs text-text-muted mt-1 font-mono">
                    Credential: {provider.key_hint} | Rate limit: {provider.rate_limit_rule}
                  </div>
                </div>

                <div className="text-[11px] font-mono text-text-muted tabular-nums">
                  checked {new Date(provider.checked_at).toISOString()}
                </div>
              </div>

              {provider.last_error && (
                <div className="px-4 py-2 border-b border-border bg-warn/10 text-xs text-warn">
                  Notice: {provider.last_error}
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-surface-elevated text-text-muted text-left border-b border-border">
                      <th className="py-2 px-4 font-medium">Endpoint</th>
                      <th className="py-2 px-4 font-medium">Status</th>
                      <th className="py-2 px-4 font-medium text-right">HTTP</th>
                      <th className="py-2 px-4 font-medium text-right">Latency</th>
                      <th className="py-2 px-4 font-medium">Detail</th>
                    </tr>
                  </thead>
                  <tbody>
                    {provider.capabilities.map((cap) => (
                      <tr
                        key={cap.endpoint}
                        className="border-b border-border last:border-b-0 hover:bg-surface-elevated/40"
                      >
                        <td className="py-2.5 px-4">
                          <div className="font-medium">{cap.label}</div>
                          <div className="text-[11px] font-mono text-text-muted">
                            {cap.endpoint}
                          </div>
                        </td>
                        <td className="py-2.5 px-4">
                          <StatusBadge status={cap.status} />
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-text-muted">
                          {cap.http_status ?? "n/a"}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-text-muted">
                          {cap.latency_ms !== null ? `${cap.latency_ms.toFixed(1)} ms` : "n/a"}
                        </td>
                        <td className="py-2.5 px-4 text-text-muted">{cap.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </div>
      ) : null}

      {/* Coverage, Delays & Rate-Limit Rules */}
      <section className="bg-surface border border-border rounded p-5 space-y-3 text-xs">
        <div>
          <h2 className="font-serif text-lg font-semibold">
            Data Coverage, Latency & Rate-Limit Disclosures
          </h2>
          <p className="text-text-muted mt-0.5">
            Every figure displayed inside FinSight AI carries its upstream source tag and as-of timestamp.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-3 rounded border border-border bg-bg space-y-1">
            <div className="font-mono font-semibold text-text">SEC EDGAR (Official)</div>
            <div className="text-text-muted">
              Scope: US-listed equities (`company_tickers.json`), Submissions, XBRL companyfacts, 8-K Ex-99.1, Form 4 insiders, 13F/13G holders.
            </div>
            <div className="font-mono text-[11px] text-text-muted">
              Rate Limit: 10 req/s enforced by backend token bucket + User-Agent header.
            </div>
          </div>
          <div className="p-3 rounded border border-border bg-bg space-y-1">
            <div className="font-mono font-semibold text-text">Financial Modeling Prep</div>
            <div className="text-text-muted">
              Scope: Market quotes, sector performance, market movers, earnings calendar, estimates, peers, and news when keyed.
            </div>
            <div className="font-mono text-[11px] text-text-muted">
              Delay: Real-time or 15m delayed according to upstream plan response.
            </div>
          </div>
          <div className="p-3 rounded border border-border bg-bg space-y-1">
            <div className="font-mono font-semibold text-text">FRED Macro & Economic</div>
            <div className="text-text-muted">
              Scope: Federal Reserve macro time series (DGS10, FEDFUNDS, CPI, UNRATE, GDP) and release schedule calendar.
            </div>
            <div className="font-mono text-[11px] text-text-muted">
              Delay: Official release cadence; daily Redis caching.
            </div>
          </div>
          <div className="p-3 rounded border border-border bg-bg space-y-1">
            <div className="font-mono font-semibold text-text">Alpha Vantage (Backup)</div>
            <div className="text-text-muted">
              Scope: Optional backup US equity quotes and historical OHLCV bars when FMP is unconfigured or rate limited.
            </div>
            <div className="font-mono text-[11px] text-text-muted">
              Rate Limit: Conservative 5 req/min free-tier quota guard.
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
