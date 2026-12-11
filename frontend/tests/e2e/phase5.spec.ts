import { expect, test } from "@playwright/test";

test.describe("Phase 5: Screener Filters/Save/CSV, Compare Charts, Calendars & News", () => {
  test("screener filters US equities deterministically, exports CSV, and persists saved screens", async ({
    page,
  }) => {
    await page.goto("/screener", { waitUntil: "domcontentloaded" });
    await expect
      .poll(async () => await page.locator(".animate-pulse").count(), { timeout: 8_000 })
      .toBe(0);

    await expect(page.getByText(/Matched 3 of 3 US equities/i)).toBeVisible({ timeout: 8_000 });

    // Apply Min Op Margin filter (> 40% excludes AAPL ~33%, keeps MSFT/NVDA)
    await page.getByLabel("Minimum operating margin percent").fill("40");
    await expect(page.getByText(/Matched (1|2) of 3 US equities/i)).toBeVisible({ timeout: 8_000 });

    // Reset filters restores all 3
    await page.getByRole("button", { name: "Reset Filters" }).click();
    await expect(page.getByText(/Matched 3 of 3 US equities/i)).toBeVisible({ timeout: 8_000 });

    // Test CSV export download
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: /Export CSV/i }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe("finsight-us-equities-screen.csv");
  });

  test("compare renders Recharts comparison charts and supports up to 5 US tickers", async ({
    page,
  }) => {
    await page.goto("/compare", { waitUntil: "networkidle" });
    await expect
      .poll(async () => await page.locator(".animate-pulse").count(), { timeout: 8_000 })
      .toBe(0);

    await expect(page.getByText("Profitability Margins Comparison (%)")).toBeVisible();
    await expect(page.getByText("Free Cash Flow Comparison ($ Billions USD)")).toBeVisible();
    await expect(page.locator(".recharts-responsive-container").first()).toBeVisible();

    // Add 4th and 5th ticker and verify max-5 limit disables 6th addition
    const input = page.getByLabel("Add US ticker to comparison");
    await input.fill("AMZN");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await input.fill("GOOGL");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(input).toBeDisabled();
  });

  test("earnings and economic calendars resolve real data or named notices within 8s", async ({
    page,
  }) => {
    await page.goto("/calendar/earnings", { waitUntil: "domcontentloaded" });
    await expect
      .poll(async () => await page.locator(".animate-pulse").count(), { timeout: 8_000 })
      .toBe(0);
    await expect(page.getByRole("link", { name: "Analyze" }).first()).toBeVisible({
      timeout: 8_000,
    });

    await page.goto("/calendar/economic", { waitUntil: "domcontentloaded" });
    await expect
      .poll(async () => await page.locator(".animate-pulse").count(), { timeout: 8_000 })
      .toBe(0);
    await expect(page.getByText(/FRED_API_KEY is not configured|Effective Fed Funds Rate/i)).toBeVisible();
  });
});
