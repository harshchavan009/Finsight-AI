"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ExternalLink, FileText, Upload } from "lucide-react";
import { DataStateError } from "@/components/DataStateError";
import {
  CitedHighlight,
  fetchTranscriptAnalysis,
  uploadCompanyTranscript,
} from "@/lib/api";
import { formatIsoShort } from "@/lib/format";

function HighlightCard({
  title,
  items,
  emptyMessage,
}: {
  title: string;
  items: CitedHighlight[];
  emptyMessage: string;
}) {
  return (
    <section className="bg-surface border border-border rounded p-4 space-y-3">
      <div className="text-xs font-semibold">{title}</div>
      {items.length === 0 ? (
        <div className="text-xs text-text-muted">{emptyMessage}</div>
      ) : (
        <div className="space-y-2">
          {items.map((item, idx) => (
            <div key={idx} className="p-3 rounded border border-border bg-bg text-xs space-y-1.5">
              <p className="leading-relaxed">{item.text}</p>
              <div className="flex items-center justify-between text-[11px] font-mono text-text-muted">
                <span>Source: {item.source_label}</span>
                {item.source_url && (
                  <a
                    href={item.source_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-accent hover:underline"
                  >
                    <span>sec.gov Source</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export function TranscriptTab({ ticker }: { ticker: string }) {
  const queryClient = useQueryClient();
  const [selectedUploadId, setSelectedUploadId] = useState<number | undefined>(undefined);
  const [uploadTitle, setUploadTitle] = useState("");
  const [uploadContent, setUploadContent] = useState("");
  const [showUploadForm, setShowUploadForm] = useState(false);

  const query = useQuery({
    queryKey: ["transcript-analysis", ticker, selectedUploadId ?? "auto"],
    queryFn: () => fetchTranscriptAnalysis(ticker, selectedUploadId),
  });

  const uploadMutation = useMutation({
    mutationFn: () =>
      uploadCompanyTranscript(ticker, {
        title: uploadTitle.trim(),
        content: uploadContent.trim(),
      }),
    onSuccess: (created) => {
      setUploadTitle("");
      setUploadContent("");
      setShowUploadForm(false);
      setSelectedUploadId(created.id);
      queryClient.invalidateQueries({ queryKey: ["transcript-analysis", ticker] });
    },
  });

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    if (!uploadTitle.trim()) {
      setUploadTitle(file.name.replace(/\.[^.]+$/, ""));
    }
    setUploadContent(text);
  };

  return (
    <div className="space-y-5">
      {/* Header & Source Selector */}
      <div className="bg-surface border border-border rounded p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <FileText className="h-4 w-4 text-accent" />
            <span>Earnings Call Transcript / 8-K Release Analyst</span>
          </div>
          {query.data && (
            <div className="text-[11px] font-mono text-text-muted flex flex-wrap items-center gap-3">
              <span>Source Type: {query.data.source_type}</span>
              <span>Report Date: {query.data.report_date || "n/a"}</span>
              <span>as of {formatIsoShort(query.data.as_of)}</span>
              {query.data.source_url && (
                <a
                  href={query.data.source_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-accent hover:underline"
                >
                  <span>Original SEC Exhibit</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {query.data && query.data.uploaded_transcripts.length > 0 && (
            <select
              aria-label="Select transcript source"
              value={selectedUploadId ?? ""}
              onChange={(e) =>
                setSelectedUploadId(e.target.value ? Number(e.target.value) : undefined)
              }
              className="px-2.5 py-1.5 text-xs font-mono bg-bg border border-border rounded"
            >
              <option value="">Provider / SEC 8-K Exhibit 99.1</option>
              {query.data.uploaded_transcripts.map((u) => (
                <option key={u.id} value={u.id}>
                  Uploaded: {u.title}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => setShowUploadForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-border bg-surface-elevated hover:bg-bg transition-colors"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Upload Transcript</span>
          </button>
        </div>
      </div>

      {/* Upload Form */}
      {showUploadForm && (
        <section className="bg-surface border border-border rounded p-4 space-y-3">
          <div className="text-xs font-semibold">Upload Earnings Call Transcript (.txt / .md)</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={uploadTitle}
              onChange={(e) => setUploadTitle(e.target.value)}
              placeholder="Title (e.g. Q4 2026 Earnings Call)"
              aria-label="Transcript title"
              className="px-3 py-2 text-xs bg-bg border border-border rounded focus:outline-none focus:border-accent"
            />
            <input
              type="file"
              accept=".txt,.md"
              onChange={handleFileUpload}
              aria-label="Choose transcript text file"
              className="text-xs text-text-muted file:mr-3 file:py-1.5 file:px-3 file:rounded file:border file:border-border file:bg-surface-elevated file:text-xs file:text-text"
            />
          </div>
          <textarea
            rows={5}
            value={uploadContent}
            onChange={(e) => setUploadContent(e.target.value)}
            placeholder="Paste transcript text here (minimum 50 characters)..."
            aria-label="Transcript content"
            className="w-full p-3 text-xs font-mono bg-bg border border-border rounded focus:outline-none focus:border-accent"
          />
          {uploadMutation.isError && (
            <div className="text-xs text-loss">{(uploadMutation.error as Error).message}</div>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => uploadMutation.mutate()}
              disabled={
                uploadMutation.isPending ||
                uploadTitle.trim().length < 2 ||
                uploadContent.trim().length < 50
              }
              className="px-3 py-1.5 text-xs font-medium rounded border border-border bg-accent-solid text-white disabled:opacity-50"
            >
              {uploadMutation.isPending ? "Saving..." : "Save & Analyze Transcript"}
            </button>
            <button
              type="button"
              onClick={() => setShowUploadForm(false)}
              className="px-3 py-1.5 text-xs rounded border border-border bg-bg text-text-muted"
            >
              Cancel
            </button>
          </div>
        </section>
      )}

      {query.isLoading ? (
        <div className="space-y-4">
          <div className="h-44 rounded bg-surface border border-border animate-pulse" />
          <div className="h-44 rounded bg-surface border border-border animate-pulse" />
        </div>
      ) : query.isError ? (
        <DataStateError
          title="Transcript / Earnings Release"
          error={query.error}
          onRetry={() => query.refetch()}
        />
      ) : query.data ? (
        <div className="space-y-4">
          {query.data.qa_notice && (
            <div className="p-3 rounded border border-warn/40 bg-warn/10 text-xs text-warn flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{query.data.qa_notice}</span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <HighlightCard
              title="Management Commentary"
              items={query.data.management_commentary}
              emptyMessage="No management commentary lines matched."
            />
            <HighlightCard
              title="Outlook & Guidance"
              items={query.data.outlook}
              emptyMessage="No forward outlook statements extracted."
            />
            <HighlightCard
              title="Analyst Questions"
              items={query.data.analyst_questions}
              emptyMessage="No analyst Q&A turns found in this document."
            />
            <HighlightCard
              title="Recurring Concerns & Headwinds"
              items={query.data.recurring_concerns}
              emptyMessage="No recurring risk or headwind mentions extracted."
            />
          </div>

          <section className="bg-surface border border-border rounded p-4 space-y-2">
            <div className="text-xs font-semibold">Document Excerpt</div>
            <pre className="text-[11px] font-mono text-text-muted whitespace-pre-wrap max-h-64 overflow-y-auto bg-bg p-3 rounded border border-border">
              {query.data.raw_excerpt}
            </pre>
          </section>
        </div>
      ) : null}
    </div>
  );
}
