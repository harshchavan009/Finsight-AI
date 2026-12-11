"use client";

import { AlertTriangle, RefreshCw } from "lucide-react";

export function classifyErrorCause(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("timed out") || lower.includes("abort")) {
    return "Upstream Request Timeout (>7s)";
  }
  if (lower.includes("429") || lower.includes("rate limit")) {
    return "Provider Rate Limit Reached";
  }
  if (lower.includes("not configured") || lower.includes("api_key")) {
    return "Missing Provider API Key";
  }
  if (lower.includes("plan") || lower.includes("401") || lower.includes("402") || lower.includes("403")) {
    return "Endpoint Plan Restriction / Auth Required";
  }
  if (lower.includes("404") || lower.includes("not found")) {
    return "US SEC Ticker Not Found";
  }
  if (lower.includes("failed to fetch") || lower.includes("networkerror")) {
    return "Backend Unreachable / Network Error";
  }
  return "Provider or Backend Error";
}

export function DataStateError({
  title,
  error,
  onRetry,
}: {
  title?: string;
  error: unknown;
  onRetry?: () => void;
}) {
  const rawMessage = error instanceof Error ? error.message : String(error || "Unknown error");
  const cause = classifyErrorCause(rawMessage);

  return (
    <div
      role="alert"
      className="p-4 rounded border border-loss/40 bg-loss/10 text-xs space-y-2"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 font-semibold text-loss">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>{title ? `${title}: ${cause}` : cause}</span>
          </div>
          <p className="text-text-muted break-words font-mono text-[11px]">{rawMessage}</p>
        </div>

        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded border border-border bg-surface text-text hover:bg-surface-elevated shrink-0"
          >
            <RefreshCw className="h-3 w-3" />
            <span>Retry</span>
          </button>
        )}
      </div>
    </div>
  );
}
