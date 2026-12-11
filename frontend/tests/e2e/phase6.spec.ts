import { expect, test } from "@playwright/test";

test.describe("Phase 6: Split-View Filing Reader, Grounded RAG & Citation Highlighting", () => {
  test("navigates from Filings tab to split reader, queries filing RAG, highlights cited passage, and refuses weak evidence", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/company/AAPL?tab=filings", { waitUntil: "domcontentloaded" });
    await expect
      .poll(async () => await page.locator(".animate-pulse").count(), { timeout: 8_000 })
      .toBe(0);

    // Pick 8-K filter for fast real filing indexing inside E2E budget
    await page.getByRole("button", { name: "8-K", exact: true }).click();
    const readerLink = page.getByRole("link", { name: "Reader" }).first();
    await expect(readerLink).toBeVisible();
    await readerLink.click();

    await expect(page).toHaveURL(/\/filings\/AAPL\//);
    await expect(page.locator('[data-shell-mode="split"]')).toBeVisible();
    await expect
      .poll(async () => await page.locator(".animate-pulse").count(), { timeout: 15_000 })
      .toBe(0);

    await expect(page.getByTestId("filing-split-reader")).toBeVisible();
    await expect(page.getByText(/Key Structural Sections/i)).toBeVisible();

    // Click first Key Structural Section note -> verify left pane marks exact chunk highlighted
    const noteBtn = page.locator("aside section button").first();
    await noteBtn.click();
    await expect(page.locator('article[data-highlighted="true"]')).toHaveCount(1);

    // Ask an unrelated question -> verifies weak-evidence refusal works cleanly
    const askInput = page.getByLabel("Ask filing RAG question");
    await askInput.fill("xylophone submarine quantum recipe");
    await page.getByRole("button", { name: "Ask", exact: true }).click();
    await expect(page.getByText(/Insufficient evidence/i).first()).toBeVisible({ timeout: 10_000 });
  });

  test("Ask citation click in split reader scrolls and highlights exact matching chunk", async ({
    page,
  }) => {
    await page.route("**/api/v1/companies/AAPL/filings/0000320193-26-000026/reader", async (route) => {
      const now = new Date().toISOString();
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ticker: "AAPL",
          cik: "0000320193",
          filing_type: "10-K",
          accession_number: "0000320193-26-000026",
          filing_date: "2026-11-01",
          report_date: "2026-09-26",
          sec_url: "https://www.sec.gov/example.htm",
          embedding_model: "local-hash-768",
          ingested_at: now,
          sections: [
            { section_name: "Item 1. Business", first_chunk_id: 901, chunk_count: 1 },
            { section_name: "Item 1A. Risk Factors", first_chunk_id: 902, chunk_count: 1 },
          ],
          notes: [
            {
              title: "Section Note: Item 1. Business",
              section_name: "Item 1. Business",
              chunk_id: 901,
              excerpt: "Consumer hardware and services ecosystems.",
            },
          ],
          chunks: [
            {
              chunk_id: 901,
              chunk_index: 0,
              section_name: "Item 1. Business",
              content: "Consumer hardware, silicon platforms, and subscription services ecosystems.",
            },
            {
              chunk_id: 902,
              chunk_index: 1,
              section_name: "Item 1A. Risk Factors",
              content: "Semiconductor supply chain constraints and international regulatory scrutiny.",
            },
          ],
        }),
      });
    });

    await page.route("**/api/v1/companies/AAPL/rag/ask", async (route) => {
      const now = new Date().toISOString();
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ticker: "AAPL",
          question: "What risk factors are disclosed?",
          answer: "The filing identifies semiconductor supply chain and regulatory risks [1].",
          insufficient_evidence: false,
          llm_mode: "extractive_fallback",
          llm_provider: "gemini",
          injection_sanitized: false,
          as_of: now,
          citations: [
            {
              citation_index: 1,
              chunk_id: 902,
              filing_type: "10-K",
              accession_number: "0000320193-26-000026",
              filing_date: "2026-11-01",
              section_name: "Item 1A. Risk Factors",
              sec_url: "https://www.sec.gov/example.htm",
              excerpt: "Semiconductor supply chain constraints and international regulatory scrutiny.",
              rerank_score: 0.91,
            },
          ],
        }),
      });
    });

    await page.goto("/filings/AAPL/0000320193-26-000026", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("filing-split-reader")).toBeVisible({ timeout: 8_000 });

    // Click passage #901 first, then run RAG question & click [1] citation targeting #902
    await page.getByRole("button", { name: /Item 1\. Business/i }).first().click();
    await expect(page.locator("#chunk-901")).toHaveAttribute("data-highlighted", "true");

    await page.getByLabel("Ask filing RAG question").fill("What risk factors are disclosed?");
    await page.getByRole("button", { name: "Ask", exact: true }).click();
    await expect(page.getByRole("button", { name: "[1]", exact: true })).toBeVisible({
      timeout: 8_000,
    });
    await page.getByRole("button", { name: "[1]", exact: true }).click();
    await expect(page.locator("#chunk-902")).toHaveAttribute("data-highlighted", "true");
    await expect(page.locator("#chunk-901")).toHaveAttribute("data-highlighted", "false");
  });
});
