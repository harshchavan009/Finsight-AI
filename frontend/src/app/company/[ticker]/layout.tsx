import type { Metadata } from "next";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ ticker: string }>;
}): Promise<Metadata> {
  const { ticker } = await params;
  const clean = decodeURIComponent(ticker || "").toUpperCase();
  return {
    title: `${clean} Equity Research & SEC EDGAR Filings`,
    description: `Live financial statements, deterministic Python ratios, Form 4 insider filings, 13F holders, grounded RAG Q&A, and verified research dossiers for ${clean}.`,
    openGraph: {
      title: `${clean} | FinSight AI Equity Research`,
      description: `Deterministic SEC EDGAR financials and verified multi-agent analysis for ${clean}.`,
    },
  };
}

export default function CompanyTickerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
