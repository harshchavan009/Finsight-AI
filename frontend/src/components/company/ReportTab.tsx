"use client";

import Link from "next/link";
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
  Play,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
import {
  AgentRunEventItem,
  fetchAgentRunDetail,
  generateResearchReport,
  getAgentStreamUrl,
  getReportPdfUrl,
  listAgentRuns,
  listCompanyReports,
  replayAgentRun,
  resumeAgentRun,
  startAgentRun,
} from "@/lib/api";
import { formatCompactCurrency, formatIsoShort } from "@/lib/format";

const PIPELINE_STAGES: Array<{ id: string; label: string; group: string }> = [
  { id: "orchestrator", label: "Orchestrator", group: "Init" },
  { id: "financial_data", label: "Financial Data", group: "Parallel" },
  { id: "filings_research", label: "Filings Research", group: "Parallel" },
  { id: "earnings_analyst", label: "Earnings Analyst", group: "Parallel" },
  { id: "transcript_analyst", label: "Transcript Analyst", group: "Parallel" },
  { id: "competitor", label: "Competitor", group: "Parallel" },
  { id: "risk_analyst", label: "Risk Analyst", group: "Join" },
  { id: "report_synthesis", label: "Report Synthesis", group: "Synthesis" },
  { id: "verification", label: "Verification", group: "Audit" },
];

export function ReportTab({ ticker }: { ticker: string }) {
  const queryClient = useQueryClient();
  const [requireReview, setRequireReview] = useState(false);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [liveEventsState, setLiveEventsState] = useState<{
    runId: string;
    events: AgentRunEventItem[];
  }>({ runId: "", events: [] });
  const [reviewerNotes, setReviewerNotes] = useState("");
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);

  const runsQuery = useQuery({
    queryKey: ["agent-runs", ticker],
    queryFn: () => listAgentRuns(ticker),
  });

  const reportsQuery = useQuery({
    queryKey: ["company-reports", ticker],
    queryFn: () => listCompanyReports(ticker),
  });

  const activeRunId = selectedRunId ?? runsQuery.data?.[0]?.run_id ?? null;

  const detailQuery = useQuery({
    queryKey: ["agent-run-detail", activeRunId],
    queryFn: () => fetchAgentRunDetail(activeRunId!),
    enabled: Boolean(activeRunId),
  });

  // Subscribe to SSE progress stream while run is active
  useEffect(() => {
    if (!activeRunId) return;
    const es = new EventSource(getAgentStreamUrl(activeRunId));

    es.addEventListener("agent_event", (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as AgentRunEventItem;
        setLiveEventsState((prev) => {
          const base = prev.runId === activeRunId ? prev.events : [];
          if (base.some((p) => p.seq === parsed.seq)) return prev;
          return { runId: activeRunId, events: [...base, parsed] };
        });
      } catch {
        // ignore malformed frame
      }
    });

    es.addEventListener("status", () => {
      queryClient.invalidateQueries({ queryKey: ["agent-run-detail", activeRunId] });
      queryClient.invalidateQueries({ queryKey: ["agent-runs", ticker] });
      es.close();
    });

    es.onerror = () => {
      es.close();
    };

    return () => es.close();
  }, [activeRunId, queryClient, ticker]);

  const startMutation = useMutation({
    mutationFn: () => startAgentRun(ticker, requireReview),
    onSuccess: (created) => {
      setLiveEventsState({ runId: created.run_id, events: [] });
      setSelectedRunId(created.run_id);
      queryClient.invalidateQueries({ queryKey: ["agent-runs", ticker] });
    },
  });

  const resumeMutation = useMutation({
    mutationFn: () => resumeAgentRun(activeRunId!, reviewerNotes),
    onSuccess: () => {
      setReviewerNotes("");
      queryClient.invalidateQueries({ queryKey: ["agent-run-detail", activeRunId] });
      queryClient.invalidateQueries({ queryKey: ["agent-runs", ticker] });
    },
  });

  const replayMutation = useMutation({
    mutationFn: () => replayAgentRun(activeRunId!),
    onSuccess: (created) => {
      setLiveEventsState({ runId: created.run_id, events: [] });
      setSelectedRunId(created.run_id);
      queryClient.invalidateQueries({ queryKey: ["agent-runs", ticker] });
    },
  });

  const reportMutation = useMutation({
    mutationFn: () =>
      generateResearchReport(
        ticker,
        detail?.status === "completed" ? detail.run_id : undefined
      ),
    onSuccess: (created) => {
      setSelectedReportId(created.report_id);
      queryClient.invalidateQueries({ queryKey: ["company-reports", ticker] });
    },
  });

  const activeReport =
    reportsQuery.data?.find((r) => r.report_id === selectedReportId) ??
    reportsQuery.data?.[0] ??
    null;

  const detail = detailQuery.data;
  const liveEvents = liveEventsState.runId === activeRunId ? liveEventsState.events : [];
  const mergedEvents =
    liveEvents.length >= (detail?.events.length ?? 0) ? liveEvents : detail?.events ?? [];

  const nodeState = (nodeId: string): "completed" | "running" | "pending" => {
    const hasCompleted =
      detail?.completed_nodes.includes(nodeId) ||
      mergedEvents.some((e) => e.node_name === nodeId && e.event_type === "node_completed");
    if (hasCompleted) return "completed";
    const hasStarted = mergedEvents.some(
      (e) => e.node_name === nodeId && e.event_type === "node_started"
    );
    if (hasStarted) return "running";
    return "pending";
  };

  return (
    <div className="space-y-5">
      {/* Control Bar */}
      <section className="bg-surface border border-border rounded p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <Bot className="h-4 w-4 text-accent" />
            <span>Autonomous AI Analyst (LangGraph Multi-Agent Pipeline)</span>
          </div>
          <div className="text-[11px] text-text-muted">
            Deterministic math and SEC data fetching in parallel, grounded synthesis, and automated verification audit.
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 text-xs text-text-muted cursor-pointer">
            <input
              type="checkbox"
              checked={requireReview}
              onChange={(e) => setRequireReview(e.target.checked)}
              className="rounded border-border"
            />
            <span>Pause for Human Review</span>
          </label>

          <button
            type="button"
            onClick={() => startMutation.mutate()}
            disabled={startMutation.isPending}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded border border-border bg-accent-solid text-white hover:opacity-90 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            <span>{startMutation.isPending ? "Starting..." : `Run Analyst for ${ticker}`}</span>
          </button>

          {activeRunId && detail && (
            <>
              <Link
                href={`/analyst/${encodeURIComponent(activeRunId)}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-mono rounded border border-border bg-bg text-accent hover:border-accent"
              >
                <span>Open in Theatre</span>
              </Link>
              <button
                type="button"
                onClick={() => replayMutation.mutate()}
                disabled={replayMutation.isPending || detail.status === "running"}
                className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-mono rounded border border-border bg-surface-elevated hover:bg-bg disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Replay</span>
              </button>
            </>
          )}
        </div>
      </section>

      {/* Run History Selector */}
      {runsQuery.data && runsQuery.data.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-text-muted font-mono">Saved Runs:</span>
          {runsQuery.data.slice(0, 6).map((r) => (
            <button
              key={r.run_id}
              type="button"
              onClick={() => setSelectedRunId(r.run_id)}
              className={`px-2.5 py-1 text-[11px] font-mono rounded border transition-colors ${
                activeRunId === r.run_id
                  ? "border-accent text-accent bg-accent/10"
                  : "border-border bg-surface text-text-muted hover:text-text"
              }`}
            >
              {r.run_id} ({r.status})
            </button>
          ))}
        </div>
      )}

      {/* Pipeline Visualizer */}
      {activeRunId && (
        <section className="bg-surface border border-border rounded p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
            <div className="text-xs font-semibold font-mono">
              Run {activeRunId} | Status:{" "}
              <span
                className={
                  detail?.status === "completed"
                    ? "text-gain"
                    : detail?.status === "failed"
                      ? "text-loss"
                      : detail?.status === "paused_for_review"
                        ? "text-warn"
                        : "text-accent"
                }
              >
                {detail?.status ?? "running"}
              </span>
            </div>
            {detail && (
              <div className="text-[11px] font-mono text-text-muted tabular-nums">
                started {formatIsoShort(detail.created_at)}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-9 gap-2">
            {PIPELINE_STAGES.map((stage) => {
              const st = nodeState(stage.id);
              return (
                <div
                  key={stage.id}
                  className={`p-2.5 rounded border text-xs space-y-1 ${
                    st === "completed"
                      ? "border-gain/40 bg-gain/10"
                      : st === "running"
                        ? "border-accent bg-accent/10"
                        : "border-border bg-bg"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-mono text-text-muted">{stage.group}</span>
                    {st === "completed" ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-gain" />
                    ) : st === "running" ? (
                      <Loader2 className="h-3.5 w-3.5 text-accent animate-spin" />
                    ) : (
                      <Clock className="h-3.5 w-3.5 text-text-muted" />
                    )}
                  </div>
                  <div className="font-medium text-[11px] leading-tight">{stage.label}</div>
                </div>
              );
            })}
          </div>

          {/* Human-in-the-Loop Gate */}
          {detail?.status === "paused_for_review" && (
            <div className="p-4 rounded border border-warn/40 bg-warn/10 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-warn">
                <PauseCircle className="h-4 w-4" />
                <span>Paused for Human Analyst Review</span>
              </div>
              <p className="text-xs text-text">
                Parallel data, filings, earnings, transcript, peer, and risk agents have completed. Inspect discovered sources below, optionally add review notes, and approve final synthesis and verification.
              </p>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={reviewerNotes}
                  onChange={(e) => setReviewerNotes(e.target.value)}
                  placeholder="Optional analyst review notes..."
                  aria-label="Analyst review notes"
                  className="flex-1 min-w-[220px] px-3 py-1.5 text-xs bg-bg border border-border rounded"
                />
                <button
                  type="button"
                  onClick={() => resumeMutation.mutate()}
                  disabled={resumeMutation.isPending}
                  className="px-3 py-1.5 text-xs font-medium rounded border border-border bg-accent-solid text-white disabled:opacity-50"
                >
                  {resumeMutation.isPending
                    ? "Resuming..."
                    : "Approve & Continue to Synthesis"}
                </button>
              </div>
            </div>
          )}

          {detail?.error_message && (
            <div className="p-3 rounded border border-loss/40 bg-loss/10 text-xs text-loss">
              Run failed: {detail.error_message}
            </div>
          )}

          {/* Live Event Log & Discovered Sources */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="border border-border rounded bg-bg p-3 space-y-2">
              <div className="text-[11px] font-semibold">Live Agent Event Stream</div>
              <div className="max-h-48 overflow-y-auto space-y-1 font-mono text-[11px]">
                {mergedEvents.length === 0 ? (
                  <div className="text-text-muted">Waiting for agent events...</div>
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
            </div>

            <div className="border border-border rounded bg-bg p-3 space-y-2">
              <div className="text-[11px] font-semibold">
                Discovered Sources ({detail?.sources.length ?? 0})
              </div>
              <div className="max-h-48 overflow-y-auto space-y-1.5 text-[11px] font-mono">
                {(detail?.sources ?? []).map((src, i) => (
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
            </div>
          </div>
        </section>
      )}

      {/* Verification Audit & Verified Output */}
      {detail?.verified_report && (
        <div className="space-y-4">
          <section className="bg-surface border border-border rounded p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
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

            {!detail.verified_report.verification_audit.passed && (
              <div className="p-2.5 rounded border border-warn/40 bg-warn/10 text-xs text-warn flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  One or more unverified claims were flagged and removed during verification.
                </span>
              </div>
            )}
          </section>

          <section className="bg-surface border border-border rounded p-5 space-y-5">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h2 className="text-base font-semibold">
                  Verified Research Brief: {detail.verified_report.ticker}
                </h2>
                <div className="text-[11px] font-mono text-text-muted">
                  Generated {formatIsoShort(detail.verified_report.generated_at)}
                </div>
              </div>
            </div>

            {detail.verified_report.sections.map((sec) => (
              <div key={sec.section_id} className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                  {sec.title}
                </h3>
                {sec.claims.length === 0 ? (
                  <div className="text-xs text-text-muted">
                    No verified claims retained for this section.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {sec.claims.map((c) => (
                      <div
                        key={c.claim_id}
                        className="p-3 rounded border border-border bg-bg text-xs space-y-1.5"
                      >
                        <p className="leading-relaxed">{c.text}</p>
                        <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-text-muted">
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
                )}
              </div>
            ))}
          </section>
        </div>
      )}

      {/* Research Report Generator & PDF Export */}
      <section className="bg-surface border border-border rounded p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold">
              <FileCheck2 className="h-4 w-4 text-accent" />
              <span>Formal Research Report & PDF Export</span>
            </div>
            <div className="text-[11px] text-text-muted">
              Compiles verified metrics, earnings insights, risks, numbered citations, and informational disclaimer into an exportable PDF report.
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => reportMutation.mutate()}
              disabled={reportMutation.isPending}
              className="px-3 py-2 text-xs font-medium rounded border border-border bg-accent-solid text-white hover:opacity-90 disabled:opacity-50"
            >
              {reportMutation.isPending ? "Generating Report..." : "Generate Report"}
            </button>

            {activeReport && (
              <a
                href={getReportPdfUrl(activeReport.report_id)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded border border-border bg-surface-elevated hover:bg-bg"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export PDF</span>
              </a>
            )}
          </div>
        </div>

        {reportMutation.isError && (
          <div className="p-3 rounded border border-loss/40 bg-loss/10 text-xs text-loss">
            Report generation failed: {(reportMutation.error as Error).message}
          </div>
        )}

        {reportsQuery.data && reportsQuery.data.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-mono text-text-muted">Saved Reports:</span>
            {reportsQuery.data.slice(0, 6).map((r) => (
              <button
                key={r.report_id}
                type="button"
                onClick={() => setSelectedReportId(r.report_id)}
                className={`px-2.5 py-1 text-[11px] font-mono rounded border ${
                  activeReport?.report_id === r.report_id
                    ? "border-accent text-accent bg-accent/10"
                    : "border-border bg-bg text-text-muted hover:text-text"
                }`}
              >
                {r.report_id} ({new Date(r.generated_at).toISOString().slice(0, 10)})
              </button>
            ))}
          </div>
        )}

        {activeReport ? (
          <div className="space-y-5 pt-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold">{activeReport.title}</h3>
                <div className="text-[11px] font-mono text-text-muted">
                  CIK {activeReport.cik || "n/a"} | {activeReport.exchange || "US"} | Generated{" "}
                  {formatIsoShort(activeReport.generated_at)}
                </div>
              </div>
              <span
                className={`px-2 py-1 text-[11px] font-mono rounded border ${
                  activeReport.verification_passed
                    ? "border-gain/40 text-gain bg-gain/10"
                    : "border-warn/40 text-warn bg-warn/10"
                }`}
              >
                Verified Claims: {activeReport.verified_claims_count} | Removed:{" "}
                {activeReport.removed_claims_count}
              </span>
            </div>

            {activeReport.metrics.length > 0 && (
              <div className="border border-border rounded overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead className="bg-surface-elevated border-b border-border text-text-muted">
                    <tr>
                      <th className="py-2 px-3 text-left font-medium">Verified Metric</th>
                      <th className="py-2 px-3 text-right font-medium">Value</th>
                      <th className="py-2 px-3 text-left font-medium">Period</th>
                      <th className="py-2 px-3 text-left font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeReport.metrics.map((m) => (
                      <tr key={m.metric_id} className="border-b border-border last:border-b-0">
                        <td className="py-1.5 px-3 font-medium">{m.label}</td>
                        <td className="py-1.5 px-3 text-right font-mono tabular-nums">
                          {m.value === null || m.status !== "ok"
                            ? "n/a"
                            : m.unit === "percent"
                              ? `${m.value.toFixed(2)}%`
                              : m.unit === "multiple"
                                ? `${m.value.toFixed(2)}x`
                                : m.unit === "ratio"
                                  ? m.value.toFixed(2)
                                  : formatCompactCurrency(m.value)}
                        </td>
                        <td className="py-1.5 px-3 font-mono text-text-muted">
                          {m.fiscal_period || "Annual"}
                        </td>
                        <td className="py-1.5 px-3 font-mono text-[11px] text-text-muted">
                          {m.status}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="space-y-4">
              {activeReport.sections.map((sec) => (
                <div key={sec.section_id} className="space-y-1.5">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                    {sec.title}
                  </h4>
                  {sec.claims.map((c) => (
                    <p key={c.claim_id} className="text-xs leading-relaxed">
                      {c.text}{" "}
                      <span className="font-mono text-accent">
                        {c.citation_indices.map((idx) => `[${idx}]`).join(" ")}
                      </span>
                    </p>
                  ))}
                </div>
              ))}
            </div>

            {activeReport.citations.length > 0 && (
              <div className="border-t border-border pt-3 space-y-1.5">
                <div className="text-xs font-semibold">Citations Appendix</div>
                {activeReport.citations.map((cit) => (
                  <div
                    key={cit.index}
                    className="text-[11px] font-mono text-text-muted flex flex-wrap items-center gap-2"
                  >
                    <span className="text-text font-semibold">[{cit.index}]</span>
                    <span>{cit.label}</span>
                    {cit.accession_number && <span>({cit.accession_number})</span>}
                    {cit.url && cit.url.startsWith("http") && (
                      <a
                        href={cit.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-accent hover:underline"
                      >
                        <span>sec.gov</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div className="p-3 rounded border border-border bg-bg text-[11px] text-text-muted">
              {activeReport.disclaimer}
            </div>
          </div>
        ) : (
          <div className="text-xs text-text-muted">
            No saved research reports yet. Run the Autonomous AI Analyst or click Generate Report above.
          </div>
        )}
      </section>
    </div>
  );
}
