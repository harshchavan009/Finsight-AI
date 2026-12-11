"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Download, ExternalLink, ShieldCheck } from "lucide-react";
import { DataStateError } from "@/components/DataStateError";
import { fetchSharedReport, getSharedReportPdfUrl } from "@/lib/api";
import { formatCompactCurrency, formatIsoShort } from "@/lib/format";

export default function SharedReportPage() {
  const params = useParams<{ token: string }>();
  const token = decodeURIComponent(params.token || "");

  const reportQuery = useQuery({
    queryKey: ["shared-report", token],
    queryFn: () => fetchSharedReport(token),
    enabled: Boolean(token),
  });

  if (reportQuery.isLoading) {
    return <div className="h-64 rounded border border-border bg-surface animate-pulse" />;
  }

  if (reportQuery.isError) {
    return (
      <div className="max-w-2xl mx-auto py-8 space-y-4">
        <DataStateError
          title="Shared Report Unavailable"
          error={reportQuery.error}
          onRetry={() => reportQuery.refetch()}
        />
        <Link
          href="/reports"
          className="inline-flex items-center gap-1.5 text-xs text-accent hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Go to Reports Library</span>
        </Link>
      </div>
    );
  }

  const report = reportQuery.data!;

  return (
    <article className="max-w-4xl mx-auto p-6 sm:p-8 rounded border border-border bg-surface space-y-6">
      <header className="border-b border-border pb-4 flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="font-mono text-[11px] uppercase tracking-wider text-accent">
            Shared Verified Research Dossier | v{report.version ?? 1}
          </div>
          <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-text">
            {report.title}
          </h1>
          <div className="text-xs font-mono text-text-muted">
            CIK {report.cik || "n/a"} | Generated {formatIsoShort(report.generated_at)}
          </div>
        </div>

        <a
          href={getSharedReportPdfUrl(token)}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded border border-border bg-accent-solid text-white"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Export PDF</span>
        </a>
      </header>

      <div className="p-3 rounded border border-gain/40 bg-gain/10 text-xs flex flex-wrap items-center justify-between gap-2 font-mono text-gain">
        <span className="inline-flex items-center gap-1.5 font-semibold">
          <ShieldCheck className="h-4 w-4" />
          <span>Verification Audit: {report.verification_passed ? "PASSED" : "FLAGGED"}</span>
        </span>
        <span>
          Retained Claims: {report.verified_claims_count} | Removed: {report.removed_claims_count}
        </span>
      </div>

      {/* Key Metrics Snapshot */}
      {report.metrics.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-serif text-lg font-semibold">Deterministic Metrics Ledger</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            {report.metrics.slice(0, 8).map((m) => (
              <div key={m.metric_id} className="p-2.5 rounded border border-border bg-bg">
                <div className="text-[11px] text-text-muted truncate">{m.label}</div>
                <div className="font-mono font-semibold tabular-nums mt-0.5">
                  {m.value === null
                    ? "n/a"
                    : m.unit === "percent"
                    ? `${m.value.toFixed(2)}%`
                    : m.unit === "multiple"
                    ? `${m.value.toFixed(2)}x`
                    : m.unit === "ratio"
                    ? m.value.toFixed(2)
                    : formatCompactCurrency(m.value, "USD")}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Report Sections */}
      <section className="space-y-5 text-xs">
        {report.sections.map((sec) => (
          <div key={sec.section_id} className="space-y-2">
            <h2 className="font-serif text-xl font-semibold text-text border-b border-border pb-1">
              {sec.title}
            </h2>
            {sec.claims.map((c) => (
              <p key={c.claim_id} className="leading-relaxed text-text">
                {c.text}
                {c.citation_indices.length > 0 && (
                  <span className="ml-1 font-mono text-[11px] text-accent">
                    [{c.citation_indices.join(", ")}]
                  </span>
                )}
              </p>
            ))}
          </div>
        ))}
      </section>

      {/* Citations */}
      {report.citations.length > 0 && (
        <section className="pt-4 border-t border-border space-y-2 text-xs">
          <h2 className="font-serif text-base font-semibold">Sources & Citations</h2>
          <div className="space-y-1 font-mono text-[11px] text-text-muted">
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
                    className="inline-flex items-center gap-1 text-accent hover:underline"
                  >
                    <span>sec.gov</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      <footer className="p-3.5 rounded border border-border bg-bg text-[11px] text-text-muted">
        {report.disclaimer}
      </footer>
    </article>
  );
}
