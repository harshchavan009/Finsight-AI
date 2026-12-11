"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AgentGraphTheatre } from "@/components/analyst/AgentGraphTheatre";

export default function AnalystRunDetailPage() {
  const params = useParams<{ runId: string }>();
  const runId = decodeURIComponent(params.runId || "");

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <Link
          href="/analyst"
          className="inline-flex items-center gap-1.5 text-xs text-text-muted hover:text-text"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>All Agent Runs</span>
        </Link>
        <span className="font-mono text-[11px] text-text-muted">
          Live Execution Theatre
        </span>
      </div>

      {runId ? (
        <AgentGraphTheatre runId={runId} />
      ) : (
        <div className="p-6 rounded border border-border bg-surface text-xs text-text-muted">
          No run ID specified.
        </div>
      )}
    </div>
  );
}
