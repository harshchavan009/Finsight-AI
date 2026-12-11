"use client";

import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  Lock,
  RefreshCw,
  Server,
  ShieldCheck,
  Users,
} from "lucide-react";
import { DataStateError } from "@/components/DataStateError";
import {
  fetchAdminOverview,
  fetchAdminTelemetry,
  fetchAdminUsers,
  fetchProviderStatus,
  fetchSessionStatus,
  logoutUser,
  triggerProviderProbe,
  updateAdminUser,
} from "@/lib/api";
import { formatIsoShort } from "@/lib/format";

export default function AdminPage() {
  const queryClient = useQueryClient();

  const sessionQuery = useQuery({
    queryKey: ["auth-session"],
    queryFn: fetchSessionStatus,
  });

  const user = sessionQuery.data?.user ?? null;
  const isAdmin = user?.role === "admin";

  const adminQuery = useQuery({
    queryKey: ["admin-overview"],
    queryFn: fetchAdminOverview,
    enabled: isAdmin,
  });

  const telemetryQuery = useQuery({
    queryKey: ["admin-telemetry"],
    queryFn: fetchAdminTelemetry,
    enabled: isAdmin,
    refetchInterval: 15_000,
  });

  const usersQuery = useQuery({
    queryKey: ["admin-users"],
    queryFn: fetchAdminUsers,
    enabled: isAdmin,
  });

  const providersQuery = useQuery({
    queryKey: ["providers-status"],
    queryFn: fetchProviderStatus,
    enabled: isAdmin,
  });

  const probeMutation = useMutation({
    mutationFn: triggerProviderProbe,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["providers-status"] });
      queryClient.invalidateQueries({ queryKey: ["admin-telemetry"] });
    },
  });

  const updateUserMutation = useMutation({
    mutationFn: ({
      userId,
      role,
      is_active,
    }: {
      userId: number;
      role?: "analyst" | "admin";
      is_active?: boolean;
    }) => updateAdminUser(userId, { role, is_active }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
    },
  });

  if (sessionQuery.isLoading) {
    return <div className="h-40 rounded bg-surface border border-border animate-pulse" />;
  }

  if (sessionQuery.isError) {
    return (
      <DataStateError
        title="Session Verification"
        error={sessionQuery.error}
        onRetry={() => sessionQuery.refetch()}
      />
    );
  }

  if (!user) {
    return (
      <div className="bg-surface border border-border rounded p-6 space-y-3 max-w-lg">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Lock className="h-4 w-4 text-warn" />
          <span>Administrator Authentication Required</span>
        </div>
        <p className="text-xs text-text-muted">
          Protected administration routes require an authenticated administrator session.
        </p>
        <Link
          href="/login"
          className="inline-block px-3 py-2 text-xs font-medium rounded border border-border bg-accent-solid text-white"
        >
          Go to Sign In
        </Link>
      </div>
    );
  }

  if (user.role !== "admin") {
    return (
      <div className="bg-surface border border-loss/40 rounded p-6 space-y-2 max-w-lg text-xs">
        <div className="font-semibold text-loss">Access Denied (403)</div>
        <p className="text-text-muted">
          Signed in as {user.email} (role: {user.role}). Administrator privileges are required for this view.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div>
          <h1 className="font-serif text-2xl font-semibold tracking-tight flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-gain" />
            <span>Protected Administration Console</span>
          </h1>
          <p className="text-xs text-text-muted font-mono">
            Signed in as {user.email} (role: {user.role})
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => probeMutation.mutate()}
            disabled={probeMutation.isPending}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded border border-border bg-accent-solid text-white"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${probeMutation.isPending ? "animate-spin" : ""}`} />
            <span>Trigger Provider Probe</span>
          </button>
          <button
            type="button"
            onClick={async () => {
              await logoutUser();
              queryClient.invalidateQueries({ queryKey: ["auth-session"] });
            }}
            className="px-3 py-2 text-xs rounded border border-border bg-surface-elevated hover:bg-bg"
          >
            Sign Out
          </button>
        </div>
      </div>

      {/* Database Inventory */}
      {adminQuery.isLoading ? (
        <div className="h-36 rounded bg-surface border border-border animate-pulse" />
      ) : adminQuery.isError ? (
        <DataStateError
          title="Admin Overview"
          error={adminQuery.error}
          onRetry={() => adminQuery.refetch()}
        />
      ) : adminQuery.data ? (
        <section className="bg-surface border border-border rounded p-4 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold">Database Record Inventory</span>
            <span className="font-mono text-text-muted">
              as of {formatIsoShort(adminQuery.data.as_of)}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
            {Object.entries(adminQuery.data.counts).map(([k, v]) => (
              <div key={k} className="p-3 rounded border border-border bg-bg space-y-1">
                <div className="text-text-muted font-mono text-[11px]">{k}</div>
                <div className="text-base font-mono font-semibold tabular-nums">{v}</div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* Provider Health Summary */}
      {providersQuery.data && (
        <section className="bg-surface border border-border rounded p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold flex items-center gap-1.5">
              <Server className="h-3.5 w-3.5 text-accent" />
              <span>Provider Circuit & Configuration Health</span>
            </span>
            <Link href="/providers" className="text-accent hover:underline font-medium">
              Full Capability Matrix
            </Link>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {providersQuery.data.providers.map((p) => (
              <div key={p.provider_id} className="p-3 rounded border border-border bg-bg space-y-1">
                <div className="font-semibold">{p.name}</div>
                <div className="font-mono text-[11px] text-text-muted">
                  Circuit:{" "}
                  <span className={p.circuit_state === "closed" ? "text-gain" : "text-loss"}>
                    {p.circuit_state}
                  </span>{" "}
                  | {p.configured ? "KEYED" : "UNKEYED"}
                </div>
                <div className="font-mono text-[10px] text-text-muted truncate">{p.rate_limit_rule}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Background Schedulers & Redis Rate-Limit Telemetry */}
      {telemetryQuery.isLoading ? (
        <div className="h-44 rounded bg-surface border border-border animate-pulse" />
      ) : telemetryQuery.isError ? (
        <DataStateError
          title="Telemetry & Queues"
          error={telemetryQuery.error}
          onRetry={() => telemetryQuery.refetch()}
        />
      ) : telemetryQuery.data ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
          <section className="bg-surface border border-border rounded p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold flex items-center gap-1.5">
                <Activity className="h-3.5 w-3.5 text-accent" />
                <span>Background Workers & Agent Queue</span>
              </span>
              <span className="font-mono text-[11px] text-text-muted">
                as of {formatIsoShort(telemetryQuery.data.as_of)}
              </span>
            </div>

            <div className="space-y-2">
              {telemetryQuery.data.jobs.map((job) => (
                <div key={job.name} className="p-3 rounded border border-border bg-bg space-y-1">
                  <div className="flex items-center justify-between font-mono">
                    <span className="font-semibold text-text">{job.name}</span>
                    <span
                      className={`px-1.5 py-0.5 text-[10px] rounded border ${
                        job.running
                          ? "border-gain/40 text-gain bg-gain/10"
                          : "border-warn/40 text-warn bg-warn/10"
                      }`}
                    >
                      {job.running ? "RUNNING" : "STOPPED"} ({job.interval_seconds}s)
                    </span>
                  </div>
                  <div className="text-[11px] text-text-muted">{job.detail}</div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-4 gap-2 pt-2 border-t border-border font-mono text-center">
              <div className="p-2 rounded border border-border bg-bg">
                <div className="text-[10px] text-text-muted">RUNNING</div>
                <div className="font-semibold">{telemetryQuery.data.agent_queue.running}</div>
              </div>
              <div className="p-2 rounded border border-border bg-bg">
                <div className="text-[10px] text-text-muted">HITL PAUSED</div>
                <div className="font-semibold">{telemetryQuery.data.agent_queue.paused_for_review}</div>
              </div>
              <div className="p-2 rounded border border-border bg-bg">
                <div className="text-[10px] text-text-muted">COMPLETED</div>
                <div className="font-semibold text-gain">{telemetryQuery.data.agent_queue.completed}</div>
              </div>
              <div className="p-2 rounded border border-border bg-bg">
                <div className="text-[10px] text-text-muted">FAILED</div>
                <div className="font-semibold text-loss">{telemetryQuery.data.agent_queue.failed}</div>
              </div>
            </div>
          </section>

          <section className="bg-surface border border-border rounded p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold">Redis Rate-Limit Telemetry</span>
              <span
                className={`font-mono text-[11px] ${
                  telemetryQuery.data.redis_connected ? "text-gain" : "text-loss"
                }`}
              >
                {telemetryQuery.data.redis_connected ? "REDIS ONLINE" : "REDIS OFFLINE"}
              </span>
            </div>
            <div className="font-mono text-[11px] text-text-muted">
              Configured Quotas: API {telemetryQuery.data.api_rate_limit_per_min}/min | LLM & Auth{" "}
              {telemetryQuery.data.llm_rate_limit_per_min}/min
            </div>
            <div className="max-h-48 overflow-y-auto space-y-1.5 font-mono text-[11px]">
              {telemetryQuery.data.active_rate_limit_buckets.length === 0 ? (
                <div className="text-text-muted p-2 rounded border border-border bg-bg">
                  No active rate-limit buckets in current 60s window.
                </div>
              ) : (
                telemetryQuery.data.active_rate_limit_buckets.map((b) => (
                  <div
                    key={b.key}
                    className="flex items-center justify-between gap-2 p-2 rounded border border-border bg-bg"
                  >
                    <span className="truncate text-text">{b.key}</span>
                    <span className="shrink-0 tabular-nums text-text-muted">
                      {b.count} / {b.limit} ({b.ttl_seconds ?? 0}s TTL)
                    </span>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      ) : null}

      {/* User Role & Status Management */}
      <section className="bg-surface border border-border rounded p-4 space-y-3 text-xs">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold flex items-center gap-1.5">
            <Users className="h-4 w-4 text-accent" />
            <span>User Role & Status Management</span>
          </h2>
          <span className="font-mono text-[11px] text-text-muted">
            {(usersQuery.data ?? []).length} account(s)
          </span>
        </div>

        {usersQuery.isLoading ? (
          <div className="h-28 rounded bg-bg animate-pulse" />
        ) : usersQuery.isError ? (
          <DataStateError error={usersQuery.error} onRetry={() => usersQuery.refetch()} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-surface-elevated text-text-muted text-left border-b border-border">
                  <th className="py-2 px-3 font-medium">ID</th>
                  <th className="py-2 px-3 font-medium">Email</th>
                  <th className="py-2 px-3 font-medium">Role</th>
                  <th className="py-2 px-3 font-medium">Status</th>
                  <th className="py-2 px-3 font-medium">Verified</th>
                  <th className="py-2 px-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {(usersQuery.data ?? []).map((u) => {
                  const isSelf = u.id === user.id;
                  return (
                    <tr
                      key={u.id}
                      data-testid={`admin-user-row-${u.email}`}
                      className="border-b border-border last:border-b-0"
                    >
                      <td className="py-2 px-3 font-mono">{u.id}</td>
                      <td className="py-2 px-3 font-mono">{u.email}</td>
                      <td className="py-2 px-3 font-mono uppercase">{u.role}</td>
                      <td className="py-2 px-3 font-mono">
                        <span className={u.is_active ? "text-gain" : "text-loss"}>
                          {u.is_active ? "ACTIVE" : "SUSPENDED"}
                        </span>
                      </td>
                      <td className="py-2 px-3 font-mono">
                        {u.is_verified ? "YES" : "PENDING"}
                      </td>
                      <td className="py-2 px-3 text-right space-x-2">
                        {isSelf ? (
                          <span className="font-mono text-[11px] text-text-muted">Current Session</span>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={updateUserMutation.isPending}
                              onClick={() =>
                                updateUserMutation.mutate({
                                  userId: u.id,
                                  role: u.role === "admin" ? "analyst" : "admin",
                                })
                              }
                              className="px-2 py-1 rounded border border-border bg-bg hover:border-accent font-mono text-[11px]"
                            >
                              {u.role === "admin" ? "Set Analyst" : "Make Admin"}
                            </button>
                            <button
                              type="button"
                              disabled={updateUserMutation.isPending}
                              onClick={() =>
                                updateUserMutation.mutate({
                                  userId: u.id,
                                  is_active: !u.is_active,
                                })
                              }
                              className="px-2 py-1 rounded border border-border bg-bg hover:text-loss font-mono text-[11px]"
                            >
                              {u.is_active ? "Suspend" : "Activate"}
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
