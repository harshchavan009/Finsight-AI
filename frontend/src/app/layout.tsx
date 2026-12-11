import type { Metadata } from "next";
import { Inter, JetBrains_Mono, Newsreader } from "next/font/google";
import { AppShell } from "@/components/AppShell";
import { QueryProvider } from "@/components/QueryProvider";
import { ThemeProvider } from "@/components/ThemeProvider";
import "./globals.css";

const newsreader = Newsreader({
  subsets: ["latin"],
  variable: "--font-serif",
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000"),
  title: {
    default: "FinSight AI | Transform Financial Data into Actionable Intelligence",
    template: "%s | FinSight AI",
  },
  description:
    "Autonomous financial and earnings research platform for US SEC-listed equities. Deterministic Python metrics, SEC EDGAR filings, hybrid RAG citations, and verified analyst reports.",
  openGraph: {
    title: "FinSight AI | The Analyst's Desk",
    description: "Transform Financial Data into Actionable Intelligence.",
    type: "website",
    siteName: "FinSight AI",
  },
  twitter: {
    card: "summary_large_image",
    title: "FinSight AI | Transform Financial Data into Actionable Intelligence",
    description:
      "Deterministic SEC EDGAR financial statements, Python ratios, grounded RAG citations, and verified AI analyst memos.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <body
        className={`${newsreader.variable} ${inter.variable} ${jetbrainsMono.variable} font-sans antialiased`}
      >
        <QueryProvider>
          <ThemeProvider>
            <AppShell>{children}</AppShell>
          </ThemeProvider>
        </QueryProvider>
      </body>
    </html>
  );
}
