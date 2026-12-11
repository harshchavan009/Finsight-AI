import { ImageResponse } from "next/og";

export const alt = "FinSight AI: The Analyst Desk for US Equity Intelligence";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px",
          backgroundColor: "#0b0d11",
          color: "#f3f4f6",
          fontFamily: "system-ui, sans-serif",
          border: "1px solid #252c38",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            fontSize: 22,
            color: "#60a5fa",
            letterSpacing: "0.08em",
          }}
        >
          <span>FINSIGHT AI</span>
          <span style={{ color: "#9ca3af" }}>THE ANALYST DESK</span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          <div style={{ fontSize: 58, fontWeight: 700, lineHeight: 1.1, letterSpacing: "-0.02em" }}>
            Transform Financial Data into Actionable Intelligence.
          </div>
          <div style={{ fontSize: 26, color: "#9ca3af", maxWidth: "960px", lineHeight: 1.4 }}>
            Live SEC EDGAR filings, deterministic Python ratio calculation, hybrid RAG citations, and verified multi-agent research reports.
          </div>
        </div>

        <div
          style={{
            display: "flex",
            gap: "36px",
            borderTop: "1px solid #252c38",
            paddingTop: "24px",
            fontSize: 20,
            color: "#9ca3af",
          }}
        >
          <span>SEC EDGAR + XBRL</span>
          <span>Python Metrics Verification</span>
          <span>10-K / 10-Q Citations</span>
        </div>
      </div>
    ),
    { ...size }
  );
}
