import Link from "next/link";

export default function PrivacyPage() {
  return (
    <article className="max-w-3xl bg-surface border border-border rounded p-6 space-y-5 text-xs leading-relaxed">
      <header className="space-y-1 border-b border-border pb-4">
        <h1 className="font-serif text-2xl sm:text-3xl font-semibold tracking-tight">Privacy Policy</h1>
        <p className="text-text-muted font-mono">Effective Date: December 10, 2026 | FinSight AI</p>
      </header>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">1. Information Processed</h2>
        <p className="text-text-muted">
          FinSight AI processes ticker lookups, watchlist entries, user-uploaded earnings transcripts, research queries, and generated report artifacts stored in your configured PostgreSQL database and Redis cache. When authentication is enabled, account credentials are stored using modern one-way password hashing and HttpOnly session cookies.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">2. Third-Party Data & AI Providers</h2>
        <p className="text-text-muted">
          Market and regulatory queries are transmitted server-side to configured providers, including SEC EDGAR (sec.gov), Financial Modeling Prep (if configured), Alpha Vantage (if configured), and your selected LLM provider (Gemini, OpenAI, or Anthropic, if configured). API keys remain strictly on the backend and are never exposed to client browsers.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">3. Data Sharing & Retention</h2>
        <p className="text-text-muted">
          FinSight AI does not sell user data or analytics telemetry. Cached provider responses expire according to configured Redis TTLs, and persisted watchlist items, uploaded transcripts, and research reports can be deleted directly by authorized users or administrators.
        </p>
      </section>

      <footer className="pt-4 border-t border-border flex items-center justify-between text-[11px] text-text-muted">
        <Link href="/terms" className="text-accent hover:underline">
          View Terms & Conditions
        </Link>
        <Link href="/" className="text-accent hover:underline">
          Return to Terminal
        </Link>
      </footer>
    </article>
  );
}
