"use client";

import Link from "next/link";
import { AlertTriangle, RefreshCw } from "lucide-react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-bg text-text font-sans antialiased flex items-center justify-center p-6">
        <div className="max-w-lg w-full p-6 rounded border border-loss/40 bg-surface space-y-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-loss shrink-0 mt-0.5" />
            <div className="space-y-1.5">
              <div className="font-mono text-xs uppercase tracking-wider text-loss">
                Critical Layout Error (500)
              </div>
              <h1 className="font-serif text-2xl font-semibold tracking-tight text-text">
                FinSight AI encountered an unrecoverable shell error
              </h1>
              <p className="text-xs text-text-muted leading-relaxed">
                {error.message || "Please retry loading the application shell."}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 pt-2 border-t border-border">
            <button
              type="button"
              onClick={reset}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded border border-border bg-accent-solid text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Reload Application</span>
            </button>
            <Link
              href="/"
              className="inline-flex items-center px-3.5 py-2 text-xs font-medium rounded border border-border bg-surface-elevated"
            >
              Home
            </Link>
          </div>
        </div>
      </body>
    </html>
  );
}
