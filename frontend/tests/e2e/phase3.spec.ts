import { expect, test } from "@playwright/test";

test.describe("Phase 3: Market Overview, FRED/FMP Telemetry, Watchlists & Accounts", () => {
  test("/markets renders live SEC 8-K disclosures, benchmarks, and named FRED/FMP notices within 8s", async ({
    page,
  }) => {
    await page.goto("/markets", { waitUntil: "domcontentloaded" });
    await expect(page.locator('[data-shell-mode="terminal"]')).toBeVisible({ timeout: 8_000 });
    await expect
      .poll(async () => await page.locator(".animate-pulse").count(), { timeout: 8_000 })
      .toBe(0);

    // Real SEC 8-K / 10-Q news feed & SEC benchmarks always resolve cleanly
    await expect(page.getByTestId("market-news-feed")).toBeVisible();
    await expect(
      page.getByTestId("market-news-feed").getByText(/sec_edgar_filings/i).first()
    ).toBeVisible();
    await expect(page.getByText("Apple Inc.").first()).toBeVisible();

    // Unconfigured FMP / FRED explicitly report missing key cause
    await expect(page.getByText(/FMP_API_KEY is not configured/i).first()).toBeVisible();
    await expect(page.getByText(/FRED_API_KEY is not configured/i).first()).toBeVisible();

    // /providers includes FRED capability card cleanly
    await page.goto("/providers", { waitUntil: "domcontentloaded" });
    await expect
      .poll(async () => await page.locator(".animate-pulse").count(), { timeout: 8_000 })
      .toBe(0);
    await expect(page.getByText(/Federal Reserve Economic Data/i)).toBeVisible();
  });

  test("/markets renders heatmap, movers, indices, and FRED strip cleanly when API feeds return data", async ({
    page,
  }) => {
    await page.route("**/api/v1/market/overview", async (route) => {
      const now = new Date().toISOString();
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          as_of: now,
          fmp_notice: null,
          fred_notice: null,
          indices: [
            {
              id: "idx-SPY",
              symbol: "SPY",
              label: "SPY ETF",
              kind: "index",
              value: 601.5,
              unit: "USD",
              delta_pct: 0.72,
              source: "fmp_quote",
              feed_type: "delayed",
              is_delayed: true,
              as_of: now,
              href: "/company/SPY",
            },
          ],
          sectors: [
            {
              id: "sec-TEC",
              symbol: "TEC",
              label: "Technology",
              kind: "sector",
              value: 1.45,
              unit: "percent",
              delta_pct: 1.45,
              source: "fmp_sector_performance",
              feed_type: "delayed",
              is_delayed: true,
              as_of: now,
              href: "/screener",
            },
          ],
          gainers: [
            {
              symbol: "NVDA",
              name: "NVIDIA Corp",
              price: 142.1,
              change: 4.5,
              changes_percentage: 3.27,
              source: "fmp_movers",
              is_delayed: true,
              as_of: now,
            },
          ],
          losers: [
            {
              symbol: "INTC",
              name: "Intel Corp",
              price: 21.3,
              change: -0.9,
              changes_percentage: -4.05,
              source: "fmp_movers",
              is_delayed: true,
              as_of: now,
            },
          ],
          macro_indicators: [
            {
              series_id: "FEDFUNDS",
              label: "Effective Fed Funds Rate",
              value: 4.33,
              previous_value: 4.58,
              delta: -0.25,
              unit: "%",
              observation_date: "2026-11-01",
              source: "fred",
              as_of: now,
            },
          ],
          news: [
            {
              id: "fmp-news-0",
              title: "US Semiconductor Demand Briefing",
              summary: "Market news entry",
              ticker: "NVDA",
              source: "Reuters",
              url: "https://example.com/brief",
              published_at: "2026-12-10",
            },
          ],
        }),
      });
    });

    await page.goto("/markets", { waitUntil: "domcontentloaded" });
    await expect
      .poll(async () => await page.locator(".animate-pulse").count(), { timeout: 8_000 })
      .toBe(0);

    await expect(page.getByText("$601.50")).toBeVisible();
    await expect(page.getByText("Technology")).toBeVisible();
    await expect(page.getByText("Effective Fed Funds Rate")).toBeVisible();
    await expect(page.getByText("+3.27%")).toBeVisible();
    await expect(page.getByText("-4.05%")).toBeVisible();
  });

  test("accounts flow: register, Google OAuth explicit notice, verify email, password reset, and watchlist + analyst notes", async ({
    page,
  }) => {
    const email = `analyst_${Date.now()}@finsight.test`;
    const pass1 = "FinSightTest#2026";
    const pass2 = "FinSightTest#2027";

    // Register via /login
    await page.goto("/login", { waitUntil: "networkidle" });
    await expect(page.locator(".animate-pulse")).toHaveCount(0, { timeout: 8_000 });

    // Check Google OAuth button reports explicit backend status cleanly
    await page.getByRole("button", { name: "Continue with Google OAuth" }).click();
    await expect(page.getByText(/GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are not configured/i)).toBeVisible();

    await page.getByRole("button", { name: "Register" }).click();
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password (min 10 chars)").fill(pass1);
    await page.locator('form button[type="submit"]').first().click();

    // Signed-in user lands on /watchlists or /admin
    await expect(page).toHaveURL(/\/(watchlists|admin)/, { timeout: 8_000 });

    // Navigate to /watchlists and test inline watchlist note + private Analyst Notes
    await page.goto("/watchlists", { waitUntil: "domcontentloaded" });
    await expect
      .poll(async () => await page.locator(".animate-pulse").count(), { timeout: 8_000 })
      .toBe(0);

    await page.getByLabel("Add ticker to watchlist").fill("AAPL");
    await page.getByLabel("Add to watchlist").click();
    await expect(page.getByRole("button", { name: /Add Note|Edit Note/i }).first()).toBeVisible({
      timeout: 8_000,
    });
    await page.getByRole("button", { name: /Add Note|Edit Note/i }).first().click();
    await page.getByLabel("Edit note for AAPL").fill("Monitor services gross margin trend");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Monitor services gross margin trend").first()).toBeVisible({
      timeout: 8_000,
    });

    // Save private analyst note
    await page.getByLabel("Analyst note heading").fill("10-K Services Mix Thesis");
    await page.getByLabel("Analyst note body").fill("Services share of gross profit continues expanding.");
    await page.getByRole("button", { name: "Save Research Note" }).click();
    await expect(page.getByText("10-K Services Mix Thesis")).toBeVisible({ timeout: 8_000 });

    // Verify email via /settings
    await page.goto("/settings", { waitUntil: "domcontentloaded" });
    await expect
      .poll(async () => await page.locator(".animate-pulse").count(), { timeout: 8_000 })
      .toBe(0);
    await page.getByRole("button", { name: "Request Token" }).click();
    await expect(page.getByText(/Dev verification token:/i)).toBeVisible({ timeout: 8_000 });
    await page.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(page.getByText("Email Verified")).toBeVisible({ timeout: 8_000 });

    // Sign out cleanly & test Password Reset flow
    await page.getByRole("button", { name: "Sign Out" }).click();
    await page.goto("/login", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Reset Password" }).click();
    await page.getByLabel("Account Email").fill(email);
    await page.getByRole("button", { name: "Request Reset Token" }).click();
    await expect(page.getByText(/Development reset token/i)).toBeVisible({ timeout: 8_000 });
    await page.getByLabel(/New Password/i).fill(pass2);
    await page.getByRole("button", { name: "Confirm Password Reset" }).click();
    await expect(page.getByText(/Password updated successfully/i)).toBeVisible({ timeout: 8_000 });
  });
});
