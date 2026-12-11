import Link from "next/link";
import { ArrowLeft, Building2, Compass, Server } from "lucide-react";

export default function NotFound() {
  return (
    <div className="max-w-2xl mx-auto py-16 space-y-6">
      <div className="space-y-2 border-b border-border pb-6">
        <div className="font-mono text-xs uppercase tracking-wider text-text-muted">
          HTTP 404 | Route Not Found
        </div>
        <h1 className="font-serif text-3xl sm:text-4xl font-semibold tracking-tight text-text">
          Research dossier not found
        </h1>
        <p className="text-sm text-text-muted leading-relaxed">
          The requested page, US equity ticker route, or filing view does not exist at this address. Verify the URL or jump directly into a verified workspace below.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Link
          href="/"
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded border border-border bg-accent-solid text-white hover:opacity-90 transition-opacity"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Return Home</span>
        </Link>
        <Link
          href="/company/AAPL"
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded border border-border bg-surface hover:bg-surface-elevated transition-colors"
        >
          <Building2 className="h-3.5 w-3.5 text-text-muted" />
          <span>Open AAPL Workspace</span>
        </Link>
        <Link
          href="/markets"
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded border border-border bg-surface hover:bg-surface-elevated transition-colors"
        >
          <Compass className="h-3.5 w-3.5 text-text-muted" />
          <span>Market Overview</span>
        </Link>
        <Link
          href="/providers"
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded border border-border bg-surface hover:bg-surface-elevated transition-colors"
        >
          <Server className="h-3.5 w-3.5 text-text-muted" />
          <span>Provider Status</span>
        </Link>
      </div>
    </div>
  );
}
