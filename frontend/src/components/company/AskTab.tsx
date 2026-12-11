"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Database,
  ExternalLink,
  MessageSquare,
  RefreshCw,
  Send,
  ShieldCheck,
} from "lucide-react";
import {
  askCompanyRag,
  AskResponse,
  CitationItem,
  fetchRagDocuments,
  ingestCompanyFilings,
} from "@/lib/api";
import { formatIsoShort } from "@/lib/format";

const SAMPLE_QUESTIONS = [
  "What are the primary risk factors disclosed in the latest 10-K?",
  "What drove revenue and operating margin changes in the latest MD&A?",
  "What liquidity, debt, or capital return plans are discussed in recent filings?",
];

function renderAnswerWithCitations(
  text: string,
  citations: CitationItem[],
  activeCitation: number | null,
  onSelectCitation: (idx: number) => void
) {
  const validIndices = new Set(citations.map((c) => c.citation_index));
  const parts = text.split(/(\[\d+\])/g);
  return parts.map((part, i) => {
    const match = part.match(/^\[(\d+)\]$/);
    if (match) {
      const idx = Number(match[1]);
      if (validIndices.has(idx)) {
        const isSelected = activeCitation === idx;
        return (
          <button
            key={i}
            type="button"
            onClick={() => onSelectCitation(idx)}
            className={`inline-flex items-center px-1.5 py-0.5 mx-0.5 text-[11px] font-mono rounded border transition-colors ${
              isSelected
                ? "border-accent-solid bg-accent-solid text-white"
                : "border-accent/50 bg-accent/10 text-accent hover:bg-accent/20"
            }`}
          >
            [{idx}]
          </button>
        );
      }
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}

export function AskTab({ ticker }: { ticker: string }) {
  const queryClient = useQueryClient();
  const [question, setQuestion] = useState("");
  const [filingFilter, setFilingFilter] = useState<string>("");
  const [lastAnswer, setLastAnswer] = useState<AskResponse | null>(null);
  const [activeCitation, setActiveCitation] = useState<number | null>(null);

  const docsQuery = useQuery({
    queryKey: ["rag-documents", ticker],
    queryFn: () => fetchRagDocuments(ticker),
  });

  const ingestMutation = useMutation({
    mutationFn: () => ingestCompanyFilings(ticker),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["rag-documents", ticker] });
    },
  });

  const askMutation = useMutation({
    mutationFn: (q: string) => askCompanyRag(ticker, q, filingFilter || undefined),
    onSuccess: (res) => {
      setLastAnswer(res);
      setActiveCitation(res.citations[0]?.citation_index ?? null);
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = question.trim();
    if (cleaned.length >= 4) {
      askMutation.mutate(cleaned);
    }
  };

  const totalChunks = (docsQuery.data ?? []).reduce((acc, d) => acc + d.chunk_count, 0);

  return (
    <div className="space-y-5">
      {/* Ingestion & Corpus Status */}
      <section className="bg-surface border border-border rounded p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <Database className="h-4 w-4 text-accent" />
            <span>Grounded Filings Index (pgvector + PostgreSQL Full-Text)</span>
          </div>
          <div className="text-[11px] font-mono text-text-muted">
            {docsQuery.isLoading
              ? "Checking indexed filings..."
              : `${docsQuery.data?.length ?? 0} ingested documents | ${totalChunks} indexed chunks`}
          </div>
        </div>

        <button
          type="button"
          onClick={() => ingestMutation.mutate()}
          disabled={ingestMutation.isPending}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded border border-border bg-accent-solid text-white hover:opacity-90 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${ingestMutation.isPending ? "animate-spin" : ""}`} />
          <span>
            {ingestMutation.isPending ? "Ingesting SEC Filings..." : "Ingest Latest SEC Filings"}
          </span>
        </button>
      </section>

      {ingestMutation.isError && (
        <div className="p-3 rounded border border-loss/40 bg-loss/10 text-xs text-loss">
          Ingestion error: {(ingestMutation.error as Error).message}
        </div>
      )}

      {ingestMutation.isSuccess && (
        <div className="p-3 rounded border border-gain/40 bg-gain/10 text-xs text-gain font-mono">
          Ingested {ingestMutation.data.newly_ingested} new filing(s), skipped{" "}
          {ingestMutation.data.skipped_existing} already indexed ({ingestMutation.data.total_chunks}{" "}
          total chunks).
        </div>
      )}

      {/* Query Form */}
      <section className="bg-surface border border-border rounded p-4 space-y-3">
        <form onSubmit={handleSubmit} className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[240px]">
            <MessageSquare className="h-3.5 w-3.5 text-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={`Ask about ${ticker} 10-K risks, MD&A drivers, or 8-K releases...`}
              aria-label="Ask grounded filings question"
              className="w-full pl-8 pr-3 py-2 text-xs bg-bg border border-border rounded focus:outline-none focus:border-accent"
            />
          </div>

          <select
            aria-label="Filter by filing type"
            value={filingFilter}
            onChange={(e) => setFilingFilter(e.target.value)}
            className="px-2.5 py-2 text-xs font-mono bg-bg border border-border rounded"
          >
            <option value="">All Filings</option>
            <option value="10-K">10-K</option>
            <option value="10-Q">10-Q</option>
            <option value="8-K EX-99.1">8-K EX-99.1</option>
            <option value="TRANSCRIPT">Uploaded Transcript</option>
          </select>

          <button
            type="submit"
            disabled={askMutation.isPending || question.trim().length < 4}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded border border-border bg-surface-elevated hover:bg-bg disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            <span>{askMutation.isPending ? "Retrieving..." : "Ask"}</span>
          </button>
        </form>

        <div className="flex flex-wrap gap-1.5">
          {SAMPLE_QUESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => {
                setQuestion(q);
                askMutation.mutate(q);
              }}
              className="px-2.5 py-1 text-[11px] rounded border border-border bg-bg text-text-muted hover:text-text hover:border-accent text-left"
            >
              {q}
            </button>
          ))}
        </div>
      </section>

      {askMutation.isError && (
        <div className="p-3 rounded border border-loss/40 bg-loss/10 text-xs text-loss">
          Query failed: {(askMutation.error as Error).message}
        </div>
      )}

      {/* Answer & Evidence Split View */}
      {lastAnswer && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <section className="lg:col-span-7 bg-surface border border-border rounded p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
              <div className="flex items-center gap-2 text-xs font-semibold">
                <ShieldCheck className="h-4 w-4 text-accent" />
                <span>Grounded Answer</span>
              </div>
              <div className="text-[10px] font-mono text-text-muted tabular-nums">
                mode: {lastAnswer.llm_mode} ({lastAnswer.llm_provider}) | as of{" "}
                {formatIsoShort(lastAnswer.as_of)}
              </div>
            </div>

            {lastAnswer.insufficient_evidence && (
              <div className="p-3 rounded border border-warn/40 bg-warn/10 text-xs text-warn flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>
                  Insufficient Evidence: Retrieval did not meet grounded confidence threshold. No speculation generated.
                </span>
              </div>
            )}

            <div className="text-xs leading-relaxed whitespace-pre-wrap">
              {renderAnswerWithCitations(
                lastAnswer.answer,
                lastAnswer.citations,
                activeCitation,
                setActiveCitation
              )}
            </div>
          </section>

          <section className="lg:col-span-5 bg-surface border border-border rounded p-4 space-y-3">
            <div className="text-xs font-semibold border-b border-border pb-2">
              Evidence Passages ({lastAnswer.citations.length})
            </div>

            {lastAnswer.citations.length === 0 ? (
              <div className="text-xs text-text-muted">No supporting passages retrieved.</div>
            ) : (
              <div className="space-y-2.5 max-h-[480px] overflow-y-auto">
                {lastAnswer.citations.map((cit) => {
                  const selected = activeCitation === cit.citation_index;
                  return (
                    <div
                      key={cit.chunk_id}
                      onClick={() => setActiveCitation(cit.citation_index)}
                      className={`p-3 rounded border text-xs space-y-1.5 cursor-pointer transition-colors ${
                        selected
                          ? "border-accent bg-accent/10"
                          : "border-border bg-bg hover:border-text-muted"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                        <span className="font-semibold text-accent">
                          [{cit.citation_index}] {cit.filing_type} | {cit.section_name}
                        </span>
                        <span className="text-text-muted tabular-nums">
                          score {cit.rerank_score.toFixed(2)}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-text-muted">
                        Acc {cit.accession_number} | Filed {cit.filing_date}
                      </div>
                      <p className="text-[11px] leading-relaxed text-text">{cit.excerpt}</p>
                      <div className="flex flex-wrap items-center gap-3 pt-1">
                        {!cit.accession_number.startsWith("UPLOAD-") &&
                          !cit.accession_number.startsWith("8K-EX99-") && (
                            <Link
                              href={`/filings/${encodeURIComponent(ticker)}/${encodeURIComponent(cit.accession_number)}?highlight=${cit.chunk_id}`}
                              className="inline-flex items-center gap-1 text-[11px] font-mono text-accent font-semibold hover:underline"
                            >
                              <span>Inspect in Reader</span>
                            </Link>
                          )}
                        {cit.sec_url.startsWith("http") && (
                          <a
                            href={cit.sec_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-mono text-text-muted hover:text-accent hover:underline"
                          >
                            <span>sec.gov Source</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
