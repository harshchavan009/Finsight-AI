"use client";

import Link from "next/link";
import { useEffect } from "react";
import { AlertTriangle, ArrowLeft, RefreshCw } from "lucide-react";

export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("FinSight route error:", error);
  }, [error]);

  return (
    <div className="max-w-2xl mx-auto py-16 space-y-6">
      <div className="p-6 rounded border border-loss/40 bg-surface space-y-4">
        <div className="flex items-start gap-3">
          <AlertTriangle className="h-5 w-5 text-loss shrink-0 mt-0.5" />
          <div className="space-y-1.5">
            <div className="font-mono text-xs uppercase tracking-wider text-loss">
              Application Error Boundary
            </div>
            <h1 className="font-serif text-2xl font-semibold tracking-tight text-text">
              Unable to render this research view
            </h1>
            <p className="text-xs text-text-muted leading-relaxed">
              {error.message || "An unexpected client or network rendering failure interrupted this workspace."}
            </p>
            {error.digest && (
              <div className="font-mono text-[11px] text-text-muted">
                Digest: {error.digest}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-border">
          <button
            type="button"
            onClick={reset}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded border border-border bg-accent-solid text-white hover:opacity-90 transition-opacity"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry View</span>
          </button>
          <Link
            href="/"
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded border border-border bg-surface-elevated hover:bg-bg transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Return Home</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
