"use client";

import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock, RefreshCw, ShieldCheck } from "lucide-react";
import {
  fetchAdminOverview,
  fetchCurrentUser,
  logoutUser,
  triggerProviderProbe,
} from "@/lib/api";
import { formatIsoShort } from "@/lib/format";

export default function AdminPage() {
  const queryClient = useQueryClient();

  const meQuery = useQuery({
    queryKey: ["auth-me"],
    queryFn: fetchCurrentUser,
    retry: false,
  });

  const adminQuery = useQuery({
    queryKey: ["admin-overview"],
    queryFn: fetchAdminOverview,
    enabled: meQuery.data?.role === "admin",
    retry: false,
  });

  const probeMutation = useMutation({
    mutationFn: triggerProviderProbe,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["providers-status"] });
    },
  });

  if (meQuery.isLoading) {
    return <div className="h-40 rounded bg-surface border border-border animate-pulse" />;
  }

  if (meQuery.isError || !meQuery.data) {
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
          className="inline-block px-3 py-2 text-xs font-medium rounded border border-border bg-accent text-white"
        >
          Go to Sign In
        </Link>
      </div>
    );
  }

  if (meQuery.data.role !== "admin") {
    return (
      <div className="bg-surface border border-loss/40 rounded p-6 space-y-2 max-w-lg text-xs">
        <div className="font-semibold text-loss">Access Denied (403)</div>
        <p className="text-text-muted">
          Signed in as {meQuery.data.email} (role: {meQuery.data.role}). Administrator privileges are required for this view.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-gain" />
            <span>Protected Administration Console</span>
          </h1>
          <p className="text-xs text-text-muted font-mono">
            Signed in as {meQuery.data.email} (role: {meQuery.data.role})
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => probeMutation.mutate()}
            disabled={probeMutation.isPending}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded border border-border bg-accent text-white"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${probeMutation.isPending ? "animate-spin" : ""}`} />
            <span>Trigger Provider Probe</span>
          </button>
          <button
            type="button"
            onClick={async () => {
              await logoutUser();
              queryClient.invalidateQueries({ queryKey: ["auth-me"] });
            }}
            className="px-3 py-2 text-xs rounded border border-border bg-surface-elevated hover:bg-bg"
          >
            Sign Out
          </button>
        </div>
      </div>

      {adminQuery.data && (
        <section className="bg-surface border border-border rounded p-4 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold">Database Record Inventory</span>
            <span className="font-mono text-text-muted">
              as of {formatIsoShort(adminQuery.data.as_of)}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            {Object.entries(adminQuery.data.counts).map(([k, v]) => (
              <div key={k} className="p-3 rounded border border-border bg-bg space-y-1">
                <div className="text-text-muted font-mono text-[11px]">{k}</div>
                <div className="text-base font-mono font-semibold tabular-nums">{v}</div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
