"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Fragment, Suspense, useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  ExternalLink,
  Highlighter,
  Search,
  Send,
  ShieldCheck,
} from "lucide-react";
import { DataStateError } from "@/components/DataStateError";
import {
  askCompanyRag,
  AskResponse,
  CitationItem,
  fetchFilingReader,
} from "@/lib/api";
import { formatIsoShort } from "@/lib/format";

function renderInlineCitations(
  answer: string,
  citations: CitationItem[],
  activeCitationIndex: number | null,
  onClickCitation: (cit: CitationItem) => void
) {
  const parts = answer.split(/(\[\d+\])/g);
  return parts.map((part, i) => {
    const match = part.match(/^\[(\d+)\]$/);
    if (match) {
      const idx = Number(match[1]);
      const target = citations.find((c) => c.citation_index === idx);
      if (target) {
        const active = activeCitationIndex === idx;
        return (
          <button
            key={i}
            type="button"
            onClick={() => onClickCitation(target)}
            className={`inline-flex items-center px-1.5 py-0.5 mx-0.5 text-[11px] font-mono rounded border transition-colors ${
              active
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

function FilingReaderContent() {
  const params = useParams<{ ticker: string; accession: string }>();
  const searchParams = useSearchParams();

  const rawTicker = decodeURIComponent(params.ticker || "AAPL").toUpperCase();
  const rawAccession = decodeURIComponent(params.accession || "");
  const initialHighlightParam = searchParams.get("highlight");
  const initialChunk = initialHighlightParam ? Number(initialHighlightParam) : null;

  const [selectedChunkOverride, setSelectedChunkOverride] = useState<number | null>(null);
  const [activeCitIdx, setActiveCitIdx] = useState<number | null>(null);
  const [scopeThisFiling, setScopeThisFiling] = useState(true);
  const [question, setQuestion] = useState("");
  const [lastAnswer, setLastAnswer] = useState<AskResponse | null>(null);
  const [sectionFilter, setSectionFilter] = useState<string>("ALL");

  const readerQuery = useQuery({
    queryKey: ["filing-reader", rawTicker, rawAccession],
    queryFn: () => fetchFilingReader(rawTicker, rawAccession),
    enabled: Boolean(rawTicker && rawAccession),
  });

  const highlightedChunkId =
    selectedChunkOverride ?? (Number.isFinite(initialChunk) ? initialChunk : null);

  const jumpToChunk = (chunkId: number, citIndex?: number) => {
    setSelectedChunkOverride(chunkId);
    if (citIndex !== undefined) setActiveCitIdx(citIndex);
    const el = document.getElementById(`chunk-${chunkId}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  useEffect(() => {
    if (!readerQuery.isSuccess || highlightedChunkId === null) return;
    const timer = setTimeout(() => {
      const el = document.getElementById(`chunk-${highlightedChunkId}`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 80);
    return () => clearTimeout(timer);
  }, [readerQuery.isSuccess, highlightedChunkId]);

  const askMutation = useMutation({
    mutationFn: (q: string) =>
      askCompanyRag(
        rawTicker,
        q,
        undefined,
        scopeThisFiling ? rawAccession : undefined
      ),
    onSuccess: (res) => {
      setLastAnswer(res);
      if (res.citations[0]) {
        jumpToChunk(res.citations[0].chunk_id, res.citations[0].citation_index);
      }
    },
  });

  const handleAsk = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = question.trim();
    if (cleaned.length >= 4) {
      askMutation.mutate(cleaned);
    }
  };

  if (readerQuery.isLoading) {
    return (
      <div className="h-full grid grid-cols-1 lg:grid-cols-12 gap-4 p-4 sm:p-6">
        <div className="lg:col-span-7 h-full rounded bg-surface border border-border animate-pulse" />
        <div className="lg:col-span-5 h-full rounded bg-surface border border-border animate-pulse" />
      </div>
    );
  }

  if (readerQuery.isError) {
    return (
      <div className="p-6 max-w-3xl mx-auto space-y-4">
        <DataStateError
          title={`Filing Reader (${rawTicker} ${rawAccession})`}
          error={readerQuery.error}
          onRetry={() => readerQuery.refetch()}
        />
        <Link
          href={`/company/${encodeURIComponent(rawTicker)}?tab=filings`}
          className="inline-flex items-center gap-1.5 text-xs text-accent hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Return to {rawTicker} Filings</span>
        </Link>
      </div>
    );
  }

  const doc = readerQuery.data!;
  const visibleChunks =
    sectionFilter === "ALL"
      ? doc.chunks
      : doc.chunks.filter((c) => c.section_name === sectionFilter);

  return (
    <div
      data-testid="filing-split-reader"
      className="h-full flex flex-col lg:flex-row divide-y lg:divide-y-0 lg:divide-x divide-border overflow-hidden"
    >
      {/* Left Pane: Parsed SEC Filing Sections & Highlightable Passages */}
      <section
        aria-label="Parsed SEC filing document pane"
        className="w-full lg:w-[58%] h-1/2 lg:h-full overflow-y-auto bg-bg flex flex-col"
      >
        <div className="sticky top-0 z-10 border-b border-border bg-surface/95 backdrop-blur-sm px-4 sm:px-6 py-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Link
                href={`/company/${encodeURIComponent(doc.ticker)}?tab=filings`}
                className="inline-flex items-center gap-1 text-text-muted hover:text-text"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>{doc.ticker}</span>
              </Link>
              <span className="text-border">/</span>
              <span className="px-2 py-0.5 font-mono font-semibold rounded border border-border bg-bg text-accent">
                Form {doc.filing_type}
              </span>
              <span className="font-mono text-text-muted">{doc.accession_number}</span>
              <span className="font-mono text-text-muted">Filed {doc.filing_date}</span>
            </div>

            <a
              href={doc.sec_url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-mono text-accent hover:underline"
            >
              <span>sec.gov Original</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>

          {/* Section Outline Navigator */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() => setSectionFilter("ALL")}
              className={`px-2 py-1 text-[11px] font-mono rounded border shrink-0 ${
                sectionFilter === "ALL"
                  ? "border-accent bg-accent/15 text-accent font-semibold"
                  : "border-border bg-bg text-text-muted hover:text-text"
              }`}
            >
              All Sections ({doc.chunks.length})
            </button>
            {doc.sections.map((sec) => (
              <button
                key={sec.section_name}
                type="button"
                onClick={() => {
                  setSectionFilter("ALL");
                  setTimeout(() => jumpToChunk(sec.first_chunk_id), 20);
                }}
                className="px-2 py-1 text-[11px] font-mono rounded border border-border bg-bg text-text-muted hover:text-text hover:border-accent shrink-0"
              >
                {sec.section_name} ({sec.chunk_count})
              </button>
            ))}
          </div>
        </div>

        <div className="p-5 sm:p-8 space-y-4 max-w-4xl">
          {visibleChunks.map((ch, idx) => {
            const showHeader =
              idx === 0 || visibleChunks[idx - 1].section_name !== ch.section_name;
            const isHighlighted = highlightedChunkId === ch.chunk_id;

            return (
              <div key={ch.chunk_id} className="space-y-2">
                {showHeader && (
                  <h2 className="font-serif text-xl font-semibold text-text pt-3 border-b border-border pb-1.5">
                    {ch.section_name}
                  </h2>
                )}
                <article
                  id={`chunk-${ch.chunk_id}`}
                  data-chunk-id={ch.chunk_id}
                  data-highlighted={isHighlighted ? "true" : "false"}
                  className={`p-3.5 rounded border text-xs sm:text-[13px] leading-relaxed transition-colors ${
                    isHighlighted
                      ? "border-accent bg-accent/10 ring-1 ring-accent text-text"
                      : "border-border/60 bg-surface text-text/90 hover:border-border"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5 font-mono text-[10px] text-text-muted">
                    <span>
                      Passage #{ch.chunk_id} | {ch.section_name}
                    </span>
                    {isHighlighted && (
                      <span className="inline-flex items-center gap-1 text-accent font-semibold">
                        <Highlighter className="h-3 w-3" />
                        <span>Cited Passage</span>
                      </span>
                    )}
                  </div>
                  <p className="whitespace-pre-wrap">{ch.content}</p>
                </article>
              </div>
            );
          })}
        </div>
      </section>

      {/* Right Pane: AI Notes, Outline & Grounded RAG Q&A Citations */}
      <aside
        aria-label="AI Notes and Grounded Citations pane"
        className="w-full lg:w-[42%] h-1/2 lg:h-full overflow-y-auto bg-surface p-4 sm:p-5 space-y-5"
      >
        <div className="space-y-1 border-b border-border pb-3">
          <div className="flex items-center justify-between gap-2">
            <h1 className="font-serif text-xl font-semibold flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-accent" />
              <span>Filing Analysis & Citations</span>
            </h1>
            <span className="font-mono text-[10px] text-text-muted">
              Indexed {formatIsoShort(doc.ingested_at)}
            </span>
          </div>
          <p className="text-xs text-text-muted">
            Click any citation or note below to scroll to and highlight the exact passage in the SEC filing.
          </p>
        </div>

        {/* Grounded Section Notes */}
        {doc.notes.length > 0 && (
          <section className="space-y-2.5">
            <div className="text-xs font-semibold">Key Structural Sections</div>
            <div className="space-y-2">
              {doc.notes.map((note) => {
                const isSelected = highlightedChunkId === note.chunk_id;
                return (
                  <button
                    key={note.chunk_id}
                    type="button"
                    onClick={() => jumpToChunk(note.chunk_id)}
                    className={`w-full text-left p-3 rounded border text-xs space-y-1 transition-colors ${
                      isSelected
                        ? "border-accent bg-accent/10"
                        : "border-border bg-bg hover:border-accent"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                      <span className="font-semibold text-accent">{note.section_name}</span>
                      <span className="text-text-muted">Passage #{note.chunk_id}</span>
                    </div>
                    <p className="text-[11px] text-text-muted line-clamp-2">{note.excerpt}</p>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Filing-Scoped Hybrid RAG Question Form */}
        <section className="p-3.5 rounded border border-border bg-bg space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold flex items-center gap-1.5">
              <Search className="h-3.5 w-3.5 text-accent" />
              <span>Ask About This Filing</span>
            </span>
            <label className="inline-flex items-center gap-1.5 font-mono text-[11px] text-text-muted cursor-pointer">
              <input
                type="checkbox"
                checked={scopeThisFiling}
                onChange={(e) => setScopeThisFiling(e.target.checked)}
                className="rounded border-border"
              />
              <span>Scope to {doc.accession_number}</span>
            </label>
          </div>

          <form onSubmit={handleAsk} className="flex items-center gap-2">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask about risks, margins, debt, revenue..."
              aria-label="Ask filing RAG question"
              className="flex-1 px-2.5 py-1.5 text-xs bg-surface border border-border rounded"
            />
            <button
              type="submit"
              disabled={askMutation.isPending || question.trim().length < 4}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded border border-border bg-accent-solid text-white disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{askMutation.isPending ? "Asking..." : "Ask"}</span>
            </button>
          </form>

          <div className="flex flex-wrap gap-1.5">
            {[
              "What risk factors are disclosed?",
              "What drove revenue and operating performance?",
              "Summarize liquidity and capital commitments.",
            ].map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => {
                  setQuestion(sample);
                  askMutation.mutate(sample);
                }}
                className="px-2 py-1 text-[10px] font-mono rounded border border-border bg-surface text-text-muted hover:text-text hover:border-accent"
              >
                {sample}
              </button>
            ))}
          </div>
        </section>

        {askMutation.isError && (
          <DataStateError
            title="RAG Query Error"
            error={askMutation.error}
          />
        )}

        {/* Grounded Answer + Interactive Highlight Citations */}
        {lastAnswer && (
          <section className="space-y-3">
            <div className="p-3.5 rounded border border-border bg-bg space-y-2 text-xs">
              <div className="flex items-center justify-between font-mono text-[10px] text-text-muted border-b border-border pb-1.5">
                <span className="inline-flex items-center gap-1 text-text font-semibold text-xs">
                  <ShieldCheck className="h-3.5 w-3.5 text-accent" />
                  <span>Grounded Answer</span>
                </span>
                <span>mode: {lastAnswer.llm_mode}</span>
              </div>

              {lastAnswer.insufficient_evidence && (
                <div className="p-2.5 rounded border border-warn/40 bg-warn/10 text-warn flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>
                    Insufficient evidence in this filing to substantiate the query. No speculation generated.
                  </span>
                </div>
              )}

              <div className="leading-relaxed whitespace-pre-wrap">
                {renderInlineCitations(
                  lastAnswer.answer,
                  lastAnswer.citations,
                  activeCitIdx,
                  (cit) => jumpToChunk(cit.chunk_id, cit.citation_index)
                )}
              </div>
            </div>

            {lastAnswer.citations.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-semibold">
                  Retrieved Citations ({lastAnswer.citations.length})
                </div>
                {lastAnswer.citations.map((cit) => {
                  const selected =
                    activeCitIdx === cit.citation_index || highlightedChunkId === cit.chunk_id;
                  return (
                    <button
                      key={cit.chunk_id}
                      type="button"
                      onClick={() => jumpToChunk(cit.chunk_id, cit.citation_index)}
                      className={`w-full text-left p-3 rounded border text-xs space-y-1 transition-colors ${
                        selected
                          ? "border-accent bg-accent/10"
                          : "border-border bg-bg hover:border-text-muted"
                      }`}
                    >
                      <div className="flex items-center justify-between font-mono text-[11px]">
                        <span className="font-semibold text-accent">
                          [{cit.citation_index}] {cit.section_name}
                        </span>
                        <span className="text-text-muted">
                          Jump to #{cit.chunk_id} | score {cit.rerank_score.toFixed(2)}
                        </span>
                      </div>
                      <p className="text-[11px] text-text-muted line-clamp-3">{cit.excerpt}</p>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </aside>
    </div>
  );
}

export default function FilingReaderPage() {
  return (
    <Suspense
      fallback={
        <div className="h-full grid grid-cols-1 lg:grid-cols-12 gap-4 p-6">
          <div className="lg:col-span-7 h-full rounded bg-surface border border-border animate-pulse" />
          <div className="lg:col-span-5 h-full rounded bg-surface border border-border animate-pulse" />
        </div>
      }
    >
      <FilingReaderContent />
    </Suspense>
  );
}
