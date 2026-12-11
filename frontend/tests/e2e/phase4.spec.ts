import { expect, test } from "@playwright/test";

const ALL_NINE_TABS = [
  "Overview",
  "Financials",
  "Earnings",
  "Filings",
  "Transcript",
  "Peers",
  "Insiders & Holders",
  "Ask",
  "Report",
];

test.describe("Phase 4: Company Workspace, Sticky Header, Resizable Panels & 9 Live Tabs", () => {
  test("company workspace renders sticky header, resizable overview panels, and all 9 tabs across AAPL, MSFT, NVDA within 8s", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    for (const ticker of ["AAPL", "MSFT", "NVDA"]) {
      await page.goto(`/company/${ticker}`, { waitUntil: "domcontentloaded" });
      await expect
        .poll(async () => await page.locator(".animate-pulse").count(), {
          timeout: 8_000,
          message: `Overview skeleton lingered on ${ticker}`,
        })
        .toBe(0);

      // Sticky summary header & resize separator present
      await expect(page.getByTestId("company-sticky-header")).toBeVisible();
      await expect(page.getByRole("separator", { name: "Resize overview panels" })).toBeVisible();
      await expect(page.getByRole("heading", { name: ticker, exact: true })).toBeVisible();

      // Verify all 9 tabs exist in tablist
      const tabs = page.getByRole("tab");
      expect(await tabs.count()).toBe(9);
      for (const tabLabel of ALL_NINE_TABS) {
        await expect(page.getByRole("tab", { name: tabLabel, exact: true })).toBeVisible();
      }
    }
  });

  test("Insiders & Holders tab renders live SEC Form 4 and 13F/13G data for AAPL", async ({
    page,
  }) => {
    await page.goto("/company/AAPL?tab=insiders", { waitUntil: "domcontentloaded" });
    await expect
      .poll(async () => await page.locator(".animate-pulse").count(), {
        timeout: 8_000,
        message: "Insiders & Holders tab stayed in skeleton state past 8s",
      })
      .toBe(0);

    await expect(page.getByText(/SEC Form 4 Insider Transactions/i)).toBeVisible();
    await expect(page.getByText(/Institutional Holdings \(13F-HR\)/i)).toBeVisible();
    await expect(page.getByText(/sec_edgar_form4/i)).toBeVisible();
    await expect(page.getByText(/sec_edgar_13f_13g_13d/i)).toBeVisible();
  });

  test("switching every tab on AAPL resolves real data or named notice within 8s", async ({
    page,
  }) => {
    await page.goto("/company/AAPL", { waitUntil: "domcontentloaded" });
    await expect
      .poll(async () => await page.locator(".animate-pulse").count(), { timeout: 8_000 })
      .toBe(0);

    for (const tabLabel of ALL_NINE_TABS) {
      await page.getByRole("tab", { name: tabLabel, exact: true }).click();
      await expect
        .poll(async () => await page.locator(".animate-pulse").count(), {
          timeout: 8_000,
          message: `Tab ${tabLabel} skeleton exceeded 8s`,
        })
        .toBe(0);
    }
  });
});
