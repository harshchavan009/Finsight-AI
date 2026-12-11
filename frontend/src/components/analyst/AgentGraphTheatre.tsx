"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileCheck2,
  Loader2,
  PauseCircle,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
import { DataStateError } from "@/components/DataStateError";
import {
  AgentRunEventItem,
  fetchAgentRunDetail,
  generateResearchReport,
  getAgentStreamUrl,
  getReportPdfUrl,
  replayAgentRun,
  resumeAgentRun,
} from "@/lib/api";
import { formatIsoShort } from "@/lib/format";

type NodeStatus = "completed" | "active" | "paused" | "failed" | "pending";

const PARALLEL_BRANCHES = [
  { id: "financial_data", label: "Financial Data", role: "SEC XBRL & Python ratios" },
  { id: "filings_research", label: "Filings Research", role: "10-K / 10-Q extraction" },
  { id: "earnings_analyst", label: "Earnings Analyst", role: "Actuals vs estimates" },
  { id: "transcript_analyst", label: "Transcript Analyst", role: "8-K EX-99.1 & Q&A" },
  { id: "competitor", label: "Competitor Analyst", role: "SIC peer comparison" },
] as const;

function resolveNodeStatus(
  nodeId: string,
  completed: string[],
  currentNode: string | null,
  runStatus: string,
  requireHumanReview: boolean
): NodeStatus {
  if (completed.includes(nodeId)) return "completed";
  if (nodeId === "human_review") {
    if (runStatus === "paused_for_review") return "paused";
    if (!requireHumanReview && completed.includes("risk_analyst")) return "completed";
  }
  if (currentNode === nodeId) {
    if (runStatus === "failed") return "failed";
    if (runStatus === "paused_for_review") return "paused";
    return "active";
  }
  if (runStatus === "failed" && !completed.includes(nodeId)) return "pending";
  return "pending";
}

function NodeCard({
  id,
  title,
  subtitle,
  status,
}: {
  id: string;
  title: string;
  subtitle: string;
  status: NodeStatus;
}) {
  const borderClass =
    status === "completed"
      ? "border-gain/50 bg-gain/10"
      : status === "active"
      ? "border-accent bg-accent/15"
      : status === "paused"
      ? "border-warn bg-warn/15"
      : status === "failed"
      ? "border-loss bg-loss/15"
      : "border-border bg-bg";

  return (
    <div
      data-testid={`theatre-node-${id}`}
      data-node-status={status}
      className={`p-3 rounded border text-xs space-y-1 transition-colors ${borderClass}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-text">{title}</span>
        {status === "completed" ? (
          <CheckCircle2 className="h-3.5 w-3.5 text-gain shrink-0" />
        ) : status === "active" ? (
          <Loader2 className="h-3.5 w-3.5 text-accent animate-spin shrink-0" />
        ) : status === "paused" ? (
          <PauseCircle className="h-3.5 w-3.5 text-warn shrink-0" />
        ) : status === "failed" ? (
          <AlertTriangle className="h-3.5 w-3.5 text-loss shrink-0" />
        ) : (
          <Clock className="h-3.5 w-3.5 text-text-muted shrink-0" />
        )}
      </div>
      <div className="font-mono text-[10px] text-text-muted truncate">{subtitle}</div>
      <div className="font-mono text-[10px] uppercase text-text-muted">{status}</div>
    </div>
  );
}

export function AgentGraphTheatre({ runId }: { runId: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [reviewerNotes, setReviewerNotes] = useState("");
  const [liveEventsState, setLiveEventsState] = useState<{
    runId: string;
    events: AgentRunEventItem[];
  }>({ runId: "", events: [] });
  const [compiledPdfId, setCompiledPdfId] = useState<string | null>(null);
  const [streamEpoch, setStreamEpoch] = useState(0);

  const detailQuery = useQuery({
    queryKey: ["agent-run-detail", runId],
    queryFn: () => fetchAgentRunDetail(runId),
    refetchInterval: (query) => (query.state.data?.status === "running" ? 1000 : false),
  });

  useEffect(() => {
    if (!runId) return;
    const es = new EventSource(getAgentStreamUrl(runId));

    es.addEventListener("agent_event", (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as AgentRunEventItem;
        setLiveEventsState((prev) => {
          const base = prev.runId === runId ? prev.events : [];
          if (base.some((p) => p.seq === parsed.seq)) return prev;
          return { runId, events: [...base, parsed] };
        });
      } catch {
        // ignore malformed frame
      }
    });

    es.addEventListener("status", () => {
      queryClient.invalidateQueries({ queryKey: ["agent-run-detail", runId] });
      queryClient.invalidateQueries({ queryKey: ["all-agent-runs"] });
      es.close();
    });

    es.onerror = () => {
      es.close();
    };

    return () => es.close();
  }, [runId, streamEpoch, queryClient]);

  const resumeMutation = useMutation({
    mutationFn: () => resumeAgentRun(runId, reviewerNotes),
    onSuccess: () => {
      setReviewerNotes("");
      setStreamEpoch((n) => n + 1);
      queryClient.invalidateQueries({ queryKey: ["agent-run-detail", runId] });
      queryClient.invalidateQueries({ queryKey: ["all-agent-runs"] });
    },
  });

  const replayMutation = useMutation({
    mutationFn: () => replayAgentRun(runId),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["all-agent-runs"] });
      router.push(`/analyst/${encodeURIComponent(created.run_id)}`);
    },
  });

  const compileReportMutation = useMutation({
    mutationFn: () => {
      const ticker = detailQuery.data?.ticker || "AAPL";
      return generateResearchReport(ticker, runId);
    },
    onSuccess: (rep) => {
      setCompiledPdfId(rep.report_id);
      queryClient.invalidateQueries({ queryKey: ["reports-library"] });
    },
  });

  if (detailQuery.isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-24 rounded bg-surface border border-border animate-pulse" />
        <div className="h-72 rounded bg-surface border border-border animate-pulse" />
      </div>
    );
  }

  if (detailQuery.isError) {
    return (
      <DataStateError
        title={`Agent Run ${runId}`}
        error={detailQuery.error}
        onRetry={() => detailQuery.refetch()}
      />
    );
  }

  const detail = detailQuery.data!;
  const streamedEvents = liveEventsState.runId === runId ? liveEventsState.events : [];
  const mergedEvents = detail.events.length > 0 ? detail.events : streamedEvents;

  const activeNodeNames = new Set(detail.completed_nodes);
  for (const ev of mergedEvents) {
    if (ev.event_type === "node_completed" && ev.node_name) {
      activeNodeNames.add(ev.node_name);
    }
  }
  const completedList = Array.from(activeNodeNames);

  return (
    <div className="space-y-6">
      {/* Run Telemetry Header */}
      <section className="p-4 sm:p-5 rounded border border-border bg-surface flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
            <Bot className="h-4 w-4 text-accent" />
            <span className="font-semibold text-accent">{detail.ticker}</span>
            <span className="text-text-muted">|</span>
            <span className="text-text">{detail.run_id}</span>
            <span
              data-testid="theatre-run-status"
              className="px-2 py-0.5 rounded border border-border bg-bg uppercase font-semibold"
            >
              {detail.status}
            </span>
          </div>
          <div className="text-[11px] font-mono text-text-muted">
            Created {formatIsoShort(detail.created_at)} | HITL Gate:{" "}
            {detail.require_human_review ? "ENABLED" : "AUTO"}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => replayMutation.mutate()}
            disabled={replayMutation.isPending || detail.status === "running"}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-border bg-surface-elevated hover:bg-bg disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Replay Run</span>
          </button>

          {detail.status === "completed" && !compiledPdfId && (
            <button
              type="button"
              onClick={() => compileReportMutation.mutate()}
              disabled={compileReportMutation.isPending}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-border bg-accent-solid text-white disabled:opacity-50"
            >
              <FileCheck2 className="h-3.5 w-3.5" />
              <span>
                {compileReportMutation.isPending ? "Compiling..." : "Save Report Version"}
              </span>
            </button>
          )}

          {compiledPdfId && (
            <a
              href={getReportPdfUrl(compiledPdfId)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-gain/40 bg-gain/10 text-gain"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export PDF</span>
            </a>
          )}

          <Link
            href={`/company/${encodeURIComponent(detail.ticker)}`}
            className="px-3 py-1.5 text-xs font-medium rounded border border-border bg-bg hover:border-accent"
          >
            Company Workspace
          </Link>
        </div>
      </section>

      {/* Interactive LangGraph Node-Diagram Theatre */}
      <section
        data-testid="agent-graph-diagram"
        className="p-5 rounded border border-border bg-surface space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
          <div>
            <h2 className="font-serif text-xl font-semibold">
              LangGraph Execution Topology
            </h2>
            <p className="text-xs text-text-muted">
              Deterministic fetchers run parallel specialist nodes before joining Risk Synthesis, optional Human Review, and Python Verification.
            </p>
          </div>
          <span className="font-mono text-[11px] text-text-muted">
            {completedList.length} nodes completed
          </span>
        </div>

        {/* Tier 1: Orchestrator */}
        <div className="max-w-xs mx-auto">
          <NodeCard
            id="orchestrator"
            title="Orchestrator"
            subtitle="Shared typed state init"
            status={resolveNodeStatus(
              "orchestrator",
              completedList,
              detail.current_node,
              detail.status,
              detail.require_human_review
            )}
          />
        </div>

        {/* Fan-out Connector SVG */}
        <div aria-hidden="true" className="hidden md:block h-7 w-full">
          <svg viewBox="0 0 1000 40" preserveAspectRatio="none" className="w-full h-full">
            <line x1="500" y1="0" x2="500" y2="18" stroke="var(--border-hairline)" strokeWidth="2" />
            <line x1="100" y1="18" x2="900" y2="18" stroke="var(--border-hairline)" strokeWidth="2" />
            {[100, 300, 500, 700, 900].map((x) => (
              <line key={x} x1={x} y1="18" x2={x} y2="40" stroke="var(--border-hairline)" strokeWidth="2" />
            ))}
          </svg>
        </div>

        {/* Tier 2: 5 Parallel Agents */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {PARALLEL_BRANCHES.map((branch) => (
            <NodeCard
              key={branch.id}
              id={branch.id}
              title={branch.label}
              subtitle={branch.role}
              status={resolveNodeStatus(
                branch.id,
                completedList,
                detail.current_node,
                detail.status,
                detail.require_human_review
              )}
            />
          ))}
        </div>

        {/* Fan-in Connector SVG */}
        <div aria-hidden="true" className="hidden md:block h-7 w-full">
          <svg viewBox="0 0 1000 40" preserveAspectRatio="none" className="w-full h-full">
            {[100, 300, 500, 700, 900].map((x) => (
              <line key={x} x1={x} y1="0" x2={x} y2="20" stroke="var(--border-hairline)" strokeWidth="2" />
            ))}
            <line x1="100" y1="20" x2="900" y2="20" stroke="var(--border-hairline)" strokeWidth="2" />
            <line x1="500" y1="20" x2="500" y2="40" stroke="var(--border-hairline)" strokeWidth="2" />
          </svg>
        </div>

        {/* Tier 3: Join, HITL Review Gate, Synthesis, Verification */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <NodeCard
            id="risk_analyst"
            title="Risk Analyst"
            subtitle="Cross-filing risk factors"
            status={resolveNodeStatus(
              "risk_analyst",
              completedList,
              detail.current_node,
              detail.status,
              detail.require_human_review
            )}
          />
          <NodeCard
            id="human_review"
            title="Human Review Gate"
            subtitle={detail.require_human_review ? "HITL pause checkpoint" : "Auto-approved path"}
            status={resolveNodeStatus(
              "human_review",
              completedList,
              detail.current_node,
              detail.status,
              detail.require_human_review
            )}
          />
          <NodeCard
            id="report_synthesis"
            title="Report Synthesis"
            subtitle="Draft cited commentary"
            status={resolveNodeStatus(
              "report_synthesis",
              completedList,
              detail.current_node,
              detail.status,
              detail.require_human_review
            )}
          />
          <NodeCard
            id="verification"
            title="Verification Gate"
            subtitle="Recompute & audit claims"
            status={resolveNodeStatus(
              "verification",
              completedList,
              detail.current_node,
              detail.status,
              detail.require_human_review
            )}
          />
        </div>

        {/* Human-In-The-Loop Pause Control */}
        {detail.status === "paused_for_review" && (
          <div className="p-4 rounded border border-warn/40 bg-warn/10 space-y-3 text-xs">
            <div className="font-semibold text-warn flex items-center gap-2">
              <PauseCircle className="h-4 w-4" />
              <span>Paused at Human Review Gate</span>
            </div>
            <p className="text-text-muted">
              Inspect intermediate tool calls and retrieved SEC EDGAR sources below, add optional reviewer notes, and resume into Report Synthesis and Python Verification.
            </p>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={reviewerNotes}
                onChange={(e) => setReviewerNotes(e.target.value)}
                placeholder="Optional reviewer guidance before synthesis..."
                aria-label="Reviewer notes"
                className="flex-1 min-w-[220px] px-3 py-1.5 bg-surface border border-border rounded"
              />
              <button
                type="button"
                onClick={() => resumeMutation.mutate()}
                disabled={resumeMutation.isPending}
                className="px-3.5 py-1.5 font-medium rounded border border-border bg-accent-solid text-white disabled:opacity-50"
              >
                {resumeMutation.isPending ? "Resuming..." : "Approve & Continue to Synthesis"}
              </button>
            </div>
          </div>
        )}

        {detail.error_message && (
          <div className="p-3 rounded border border-loss/40 bg-loss/10 text-xs text-loss">
            Run failed: {detail.error_message}
          </div>
        )}
      </section>

      {/* Streamed Event Log, Tool Calls & Sources */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
        <section className="p-4 rounded border border-border bg-surface space-y-2">
          <div className="font-semibold border-b border-border pb-2">
            Live SSE Event Log ({mergedEvents.length})
          </div>
          <div className="max-h-56 overflow-y-auto space-y-1 font-mono text-[11px]">
            {mergedEvents.length === 0 ? (
              <div className="text-text-muted">Waiting for streamed agent events...</div>
            ) : (
              mergedEvents.map((ev) => (
                <div key={ev.seq} className="flex items-start gap-2">
                  <span className="text-text-muted shrink-0">#{ev.seq}</span>
                  <span className="text-accent shrink-0">{ev.node_name}</span>
                  <span className="text-text">{ev.event_type}</span>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="p-4 rounded border border-border bg-surface space-y-2">
          <div className="font-semibold border-b border-border pb-2">
            Executed Tool Calls ({detail.tool_calls.length})
          </div>
          <div className="max-h-56 overflow-y-auto space-y-1 font-mono text-[11px]">
            {detail.tool_calls.length === 0 ? (
              <div className="text-text-muted">Pending tool invocations...</div>
            ) : (
              detail.tool_calls.map((tc, i) => (
                <div key={i} className="flex items-center justify-between gap-2">
                  <span className="text-accent">{tc.node}</span>
                  <span className="text-text-muted truncate">{tc.tool}</span>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="p-4 rounded border border-border bg-surface space-y-2">
          <div className="font-semibold border-b border-border pb-2">
            Discovered Sources ({detail.sources.length})
          </div>
          <div className="max-h-56 overflow-y-auto space-y-1.5 font-mono text-[11px]">
            {detail.sources.map((src, i) => (
              <div key={i} className="flex items-center justify-between gap-2">
                <span className="truncate text-text-muted">{src.label}</span>
                {src.url && src.url.startsWith("http") && (
                  <a
                    href={src.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-accent hover:underline shrink-0"
                  >
                    <span>link</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Verification Audit & Verified Brief */}
      {detail.verified_report && (
        <section className="p-5 rounded border border-border bg-surface space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <div className="flex items-center gap-2 text-xs font-semibold">
              <ShieldCheck className="h-4 w-4 text-gain" />
              <span>Verification Agent Audit</span>
            </div>
            <div className="text-[11px] font-mono tabular-nums">
              Verified Claims: {detail.verified_report.verification_audit.verified_claims} /{" "}
              {detail.verified_report.verification_audit.total_claims} | Removed:{" "}
              {detail.verified_report.verification_audit.removed_claims} | Recomputed Metrics:{" "}
              {detail.verified_report.verification_audit.recomputed_metrics_count}
            </div>
          </div>

          <div className="space-y-4">
            {detail.verified_report.sections.map((sec) => (
              <div key={sec.section_id} className="space-y-2">
                <h3 className="font-serif text-base font-semibold text-text">{sec.title}</h3>
                <div className="space-y-2">
                  {sec.claims.map((c) => (
                    <div
                      key={c.claim_id}
                      className="p-3 rounded border border-border bg-bg text-xs space-y-1"
                    >
                      <p className="leading-relaxed">{c.text}</p>
                      <div className="flex flex-wrap gap-3 font-mono text-[11px] text-text-muted">
                        {c.source_refs.map((sr, i) =>
                          sr.url && sr.url.startsWith("http") ? (
                            <a
                              key={i}
                              href={sr.url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-accent hover:underline"
                            >
                              <span>{sr.label}</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : (
                            <span key={i}>{sr.label}</span>
                          )
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
