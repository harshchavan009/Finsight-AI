"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Play, Workflow } from "lucide-react";
import { DataStateError } from "@/components/DataStateError";
import { listAllAgentRuns, startAgentRun } from "@/lib/api";
import { formatIsoShort } from "@/lib/format";

export default function AnalystRunsPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [ticker, setTicker] = useState("AAPL");
  const [requireHumanReview, setRequireHumanReview] = useState(false);

  const runsQuery = useQuery({
    queryKey: ["all-agent-runs"],
    queryFn: listAllAgentRuns,
  });

  const startMutation = useMutation({
    mutationFn: () => startAgentRun(ticker.trim().toUpperCase(), requireHumanReview),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["all-agent-runs"] });
      router.push(`/analyst/${encodeURIComponent(created.run_id)}`);
    },
  });

  const handleLaunch = (e: React.FormEvent) => {
    e.preventDefault();
    if (ticker.trim()) {
      startMutation.mutate();
    }
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <div className="font-mono text-[11px] uppercase tracking-wider text-text-muted">
            LangGraph Orchestrator & Verification Pipeline
          </div>
          <h1 className="font-serif text-3xl font-semibold tracking-tight text-text">
            Autonomous Analyst Theatre
          </h1>
          <p className="text-xs text-text-muted mt-1">
            Launch or replay multi-agent runs with live SSE node progress, human-in-the-loop pause checkpoints, and deterministic mathematical verification.
          </p>
        </div>
      </header>

      {/* Run Launcher */}
      <section className="p-5 rounded border border-border bg-surface space-y-4">
        <div className="text-xs font-semibold">Launch New Multi-Agent Analysis</div>
        <form onSubmit={handleLaunch} className="flex flex-wrap items-center gap-3 text-xs">
          <input
            type="text"
            value={ticker}
            onChange={(e) => setTicker(e.target.value)}
            placeholder="US Ticker (e.g. AAPL)"
            aria-label="US ticker for autonomous analyst run"
            className="px-3 py-2 font-mono bg-bg border border-border rounded w-40"
            required
          />

          <div className="flex items-center gap-1.5">
            {["AAPL", "MSFT", "NVDA"].map((sym) => (
              <button
                key={sym}
                type="button"
                onClick={() => setTicker(sym)}
                className={`px-2.5 py-1.5 font-mono rounded border ${
                  ticker.trim().toUpperCase() === sym
                    ? "border-accent bg-accent/15 text-accent font-semibold"
                    : "border-border bg-bg text-text-muted hover:text-text"
                }`}
              >
                {sym}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-2 text-text-muted cursor-pointer ml-auto">
            <input
              type="checkbox"
              checked={requireHumanReview}
              onChange={(e) => setRequireHumanReview(e.target.checked)}
              className="rounded border-border"
            />
            <span>Pause at Human Review Gate</span>
          </label>

          <button
            type="submit"
            disabled={startMutation.isPending || !ticker.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 font-medium rounded border border-border bg-accent-solid text-white hover:opacity-90 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            <span>{startMutation.isPending ? "Starting Run..." : "Launch Agent Theatre"}</span>
          </button>
        </form>

        {startMutation.isError && (
          <DataStateError title="Unable to Launch Run" error={startMutation.error} />
        )}
      </section>

      {/* Recent Runs History */}
      {runsQuery.isLoading ? (
        <div className="h-44 rounded border border-border bg-surface animate-pulse" />
      ) : runsQuery.isError ? (
        <DataStateError error={runsQuery.error} onRetry={() => runsQuery.refetch()} />
      ) : (runsQuery.data ?? []).length === 0 ? (
        <div className="p-6 rounded border border-border bg-surface space-y-2 text-xs">
          <div className="font-semibold flex items-center gap-2">
            <Workflow className="h-4 w-4 text-text-muted" />
            <span>No persisted agent runs yet</span>
          </div>
          <p className="text-text-muted">
            Select a US equity ticker above and click Launch Agent Theatre to watch the parallel LangGraph workflow execute live.
          </p>
        </div>
      ) : (
        <div className="rounded border border-border bg-surface overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-surface-elevated border-b border-border text-[11px] font-mono uppercase text-text-muted">
              <tr>
                <th className="text-left px-4 py-2.5">Run ID</th>
                <th className="text-left px-4 py-2.5">Ticker</th>
                <th className="text-left px-4 py-2.5">Status</th>
                <th className="text-left px-4 py-2.5">HITL Gate</th>
                <th className="text-left px-4 py-2.5">Current Node</th>
                <th className="text-left px-4 py-2.5">Created</th>
                <th className="text-right px-4 py-2.5">Theatre</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {(runsQuery.data ?? []).map((run) => (
                <tr key={run.run_id} className="hover:bg-surface-elevated/40">
                  <td className="px-4 py-2.5 font-mono">{run.run_id}</td>
                  <td className="px-4 py-2.5 font-mono font-semibold text-accent">{run.ticker}</td>
                  <td className="px-4 py-2.5 font-mono uppercase">{run.status}</td>
                  <td className="px-4 py-2.5 font-mono text-text-muted">
                    {run.require_human_review ? "Pause Enabled" : "Auto"}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-text-muted">
                    {run.current_node || "complete"}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-text-muted">
                    {formatIsoShort(run.created_at)}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <Link
                      href={`/analyst/${encodeURIComponent(run.run_id)}`}
                      className="inline-flex items-center gap-1 text-accent hover:underline font-medium"
                    >
                      <span>Open Theatre</span>
                      <ArrowRight className="h-3 w-3" />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
