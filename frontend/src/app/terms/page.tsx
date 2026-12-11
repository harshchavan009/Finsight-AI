import Link from "next/link";

export default function TermsPage() {
  return (
    <article className="max-w-3xl bg-surface border border-border rounded p-6 space-y-5 text-xs leading-relaxed">
      <header className="space-y-1 border-b border-border pb-4">
        <h1 className="font-serif text-2xl sm:text-3xl font-semibold tracking-tight">Terms and Conditions</h1>
        <p className="text-text-muted font-mono">Effective Date: December 10, 2026 | FinSight AI</p>
      </header>

      <section className="p-3.5 rounded border border-warn/40 bg-warn/10 space-y-1">
        <h2 className="text-xs font-semibold text-warn">
          Informational Research Only (Not Investment Advice)
        </h2>
        <p className="text-text">
          All financial metrics, filing summaries, RAG responses, agent briefs, and PDF reports produced by FinSight AI are provided strictly for informational and research purposes. FinSight AI is not a registered investment advisor, broker-dealer, or fiduciary, and nothing on this platform constitutes investment, legal, or tax advice or a recommendation to buy or sell any security.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">1. Scope & Upstream Data Accuracy</h2>
        <p className="text-text-muted">
          Coverage is limited to listed US equities registered with SEC EDGAR. Quotes, consensus estimates, and historical market prices depend on third-party provider availability and plan permissions, and may be delayed or unavailable. Always verify figures directly against official SEC filings linked in citations.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">2. Acceptable Use</h2>
        <p className="text-text-muted">
          Users must comply with upstream data provider terms of service, including SEC EDGAR fair access policies and API rate limits. Automated scraping, credential sharing, or attempts to bypass rate limits or prompt-injection safeguards are prohibited.
        </p>
      </section>

      <footer className="pt-4 border-t border-border flex items-center justify-between text-[11px] text-text-muted">
        <Link href="/privacy" className="text-accent hover:underline">
          View Privacy Policy
        </Link>
        <Link href="/" className="text-accent hover:underline">
          Return to Terminal
        </Link>
      </footer>
    </article>
  );
}
