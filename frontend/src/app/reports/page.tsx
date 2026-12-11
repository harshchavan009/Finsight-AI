"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  Link2,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { DataStateError } from "@/components/DataStateError";
import {
  createReportShare,
  generateResearchReport,
  getReportPdfUrl,
  listAllReports,
  listReportShares,
  ReportShareDTO,
  revokeReportShare,
  StructuredResearchReport,
} from "@/lib/api";
import { formatIsoShort } from "@/lib/format";

function ReportCard({ report }: { report: StructuredResearchReport }) {
  const queryClient = useQueryClient();
  const [expanded, setExpanded] = useState(false);
  const [sharesOpen, setSharesOpen] = useState(false);
  const [freshShare, setFreshShare] = useState<ReportShareDTO | null>(null);
  const [copied, setCopied] = useState(false);

  const sharesQuery = useQuery({
    queryKey: ["report-shares", report.report_id],
    queryFn: () => listReportShares(report.report_id),
    enabled: sharesOpen,
  });

  const shareMutation = useMutation({
    mutationFn: () => createReportShare(report.report_id),
    onSuccess: (created) => {
      setSharesOpen(true);
      setFreshShare(created);
      queryClient.invalidateQueries({ queryKey: ["report-shares", report.report_id] });
    },
  });

  const revokeMutation = useMutation({
    mutationFn: (shareId: number) => revokeReportShare(report.report_id, shareId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["report-shares", report.report_id] });
    },
  });

  const shareUrl =
    freshShare?.share_path && typeof window !== "undefined"
      ? `${window.location.origin}${freshShare.share_path}`
      : freshShare?.share_path ?? "";

  return (
    <article className="p-5 rounded border border-border bg-surface space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2 font-mono text-[11px]">
            <span className="text-accent font-semibold">{report.ticker}</span>
            <span className="px-1.5 py-0.5 rounded border border-border bg-bg text-text">
              v{report.version ?? 1}
            </span>
            <span className="text-text-muted">{report.report_id}</span>
          </div>
          <h2 className="font-serif text-lg font-semibold mt-0.5">{report.title}</h2>
        </div>

        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono rounded border ${
            report.verification_passed
              ? "border-gain/40 bg-gain/10 text-gain"
              : "border-warn/40 bg-warn/10 text-warn"
          }`}
        >
          <ShieldCheck className="h-3 w-3" />
          <span>{report.verification_passed ? "VERIFIED" : "FLAGGED"}</span>
        </span>
      </div>

      <div className="text-[11px] font-mono text-text-muted">
        Generated {formatIsoShort(report.generated_at)} | Claims retained:{" "}
        {report.verified_claims_count} | Removed: {report.removed_claims_count} | Citations:{" "}
        {report.citations.length}
      </div>

      <div className="pt-2 border-t border-border flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            className="text-accent hover:underline font-medium"
          >
            {expanded ? "Hide Audit & Sections" : "Inspect Audit & Sections"}
          </button>

          <button
            type="button"
            onClick={() => shareMutation.mutate()}
            disabled={shareMutation.isPending}
            className="inline-flex items-center gap-1 text-text-muted hover:text-text"
          >
            <Link2 className="h-3.5 w-3.5" />
            <span>{shareMutation.isPending ? "Minting..." : "Create Share Link"}</span>
          </button>

          <button
            type="button"
            onClick={() => setSharesOpen((s) => !s)}
            className="text-text-muted hover:text-text font-mono text-[11px]"
          >
            {sharesOpen ? "Hide Links" : "Manage Shares"}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href={`/company/${encodeURIComponent(report.ticker)}?tab=report`}
            className="text-text-muted hover:text-text text-[11px]"
          >
            Workspace
          </Link>
          <a
            href={getReportPdfUrl(report.report_id)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border border-border bg-surface-elevated hover:bg-bg"
          >
            <Download className="h-3.5 w-3.5" />
            <span>PDF</span>
          </a>
        </div>
      </div>

      {freshShare?.share_path && (
        <div className="p-3 rounded border border-gain/40 bg-gain/10 text-xs space-y-1.5">
          <div className="font-semibold text-gain flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>Private Share Link Created</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
            <Link href={freshShare.share_path} className="text-accent hover:underline break-all">
              {freshShare.share_path}
            </Link>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(shareUrl);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-border bg-surface"
            >
              <Copy className="h-3 w-3" />
              <span>{copied ? "Copied" : "Copy"}</span>
            </button>
          </div>
        </div>
      )}

      {sharesOpen && (
        <div className="p-3 rounded border border-border bg-bg space-y-2 text-xs">
          <div className="font-mono text-[11px] font-semibold">Share Tokens</div>
          {sharesQuery.isLoading ? (
            <div className="text-text-muted">Loading share tokens...</div>
          ) : (sharesQuery.data ?? []).length === 0 ? (
            <div className="text-text-muted">No share tokens generated for this report yet.</div>
          ) : (
            <div className="space-y-1.5">
              {(sharesQuery.data ?? []).map((sh) => (
                <div
                  key={sh.share_id}
                  className="flex items-center justify-between gap-2 font-mono text-[11px]"
                >
                  <span className={sh.is_revoked ? "line-through text-text-muted" : "text-text"}>
                    {sh.token_hint} ({sh.is_revoked ? "REVOKED" : "ACTIVE"})
                  </span>
                  {!sh.is_revoked && (
                    <button
                      type="button"
                      onClick={() => revokeMutation.mutate(sh.share_id)}
                      className="inline-flex items-center gap-1 text-loss hover:underline"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>Revoke</span>
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {expanded && (
        <div className="p-3.5 rounded border border-border bg-bg space-y-3 text-xs">
          {report.sections.map((sec) => (
            <div key={sec.section_id} className="space-y-1">
              <div className="font-serif font-semibold text-sm">{sec.title}</div>
              {sec.claims.map((c) => (
                <p key={c.claim_id} className="text-text-muted leading-relaxed">
                  {c.text}
                  {c.citation_indices.length > 0 && (
                    <span className="ml-1 font-mono text-[10px] text-accent">
                      [{c.citation_indices.join(", ")}]
                    </span>
                  )}
                </p>
              ))}
            </div>
          ))}
          {report.citations.length > 0 && (
            <div className="pt-2 border-t border-border space-y-1 font-mono text-[10px] text-text-muted">
              {report.citations.map((cit) => (
                <div key={cit.index} className="flex items-center justify-between gap-2">
                  <span>
                    [{cit.index}] {cit.label}
                  </span>
                  {cit.url && cit.url.startsWith("http") && (
                    <a
                      href={cit.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-0.5 text-accent hover:underline"
                    >
                      <span>sec.gov</span>
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </article>
  );
}

export default function ReportsLibraryPage() {
  const queryClient = useQueryClient();
  const [filterTicker, setFilterTicker] = useState("");
  const [appliedFilter, setAppliedFilter] = useState("");
  const [generateTicker, setGenerateTicker] = useState("AAPL");

  const reportsQuery = useQuery({
    queryKey: ["reports-library", appliedFilter],
    queryFn: () => listAllReports(appliedFilter || undefined),
  });

  const generateMutation = useMutation({
    mutationFn: () => generateResearchReport(generateTicker.trim().toUpperCase()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["reports-library"] });
    },
  });

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <div className="font-mono text-[11px] uppercase tracking-wider text-text-muted">
            Versioned Verified Research Archive
          </div>
          <h1 className="font-serif text-3xl font-semibold tracking-tight text-text">
            Reports Library
          </h1>
          <p className="text-xs text-text-muted mt-1">
            Generate versioned investment memos verified against Python metrics, mint revocable private share links, and export formal PDFs.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (generateTicker.trim()) generateMutation.mutate();
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            value={generateTicker}
            onChange={(e) => setGenerateTicker(e.target.value)}
            placeholder="AAPL"
            aria-label="US ticker to compile report for"
            className="px-3 py-1.5 text-xs font-mono bg-surface border border-border rounded w-28"
          />
          <button
            type="submit"
            disabled={generateMutation.isPending}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-border bg-accent-solid text-white disabled:opacity-50"
          >
            <FileCheck2 className="h-3.5 w-3.5" />
            <span>
              {generateMutation.isPending ? "Compiling..." : "Compile New Version"}
            </span>
          </button>
        </form>
      </header>

      {generateMutation.isError && (
        <DataStateError title="Report Generation Error" error={generateMutation.error} />
      )}

      <div className="p-4 rounded border border-border bg-surface flex flex-wrap items-center justify-between gap-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setAppliedFilter(filterTicker.trim().toUpperCase());
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            value={filterTicker}
            onChange={(e) => setFilterTicker(e.target.value)}
            placeholder="Filter by ticker (or blank for all)"
            aria-label="Filter reports library by US ticker"
            className="px-3 py-1.5 text-xs font-mono bg-bg border border-border rounded w-56"
          />
          <button
            type="submit"
            className="px-3 py-1.5 text-xs font-medium rounded border border-border bg-surface-elevated hover:bg-bg"
          >
            Filter
          </button>
          {appliedFilter && (
            <button
              type="button"
              onClick={() => {
                setFilterTicker("");
                setAppliedFilter("");
              }}
              className="px-2.5 py-1.5 text-xs font-mono text-text-muted hover:text-text"
            >
              Show All
            </button>
          )}
        </form>
      </div>

      {reportsQuery.isLoading ? (
        <div className="h-44 rounded border border-border bg-surface animate-pulse" />
      ) : reportsQuery.isError ? (
        <DataStateError error={reportsQuery.error} onRetry={() => reportsQuery.refetch()} />
      ) : (reportsQuery.data ?? []).length === 0 ? (
        <div className="p-6 rounded border border-border bg-surface space-y-2 text-xs">
          <div className="font-semibold flex items-center gap-2">
            <FileText className="h-4 w-4 text-text-muted" />
            <span>No reports saved yet{appliedFilter ? ` for ${appliedFilter}` : ""}</span>
          </div>
          <p className="text-text-muted">
            Click Compile New Version above to synthesize and verify your first structured equity research report.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {(reportsQuery.data ?? []).map((rep) => (
            <ReportCard key={rep.report_id} report={rep} />
          ))}
        </div>
      )}
    </div>
  );
}
