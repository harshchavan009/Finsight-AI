import { expect, test } from "@playwright/test";

const ROUTES = [
  "/",
  "/company/AAPL",
  "/company/MSFT",
  "/company/NVDA",
  "/providers",
  "/admin",
  "/login",
  "/privacy",
  "/terms",
];

test.describe("Phase 0: Full-Stack Wiring, 8s Skeleton Rule & Live US Equity Data", () => {
  test("every route resolves within 8s with zero stuck skeletons or console crashes", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const failedNetwork: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(`[${page.url()}] ${msg.text()}`);
      }
    });
    page.on("pageerror", (err) => {
      pageErrors.push(`[${page.url()}] ${err.message}`);
    });
    page.on("requestfailed", (req) => {
      const errText = req.failure()?.errorText || "failed";
      // Long-lived SSE EventSource streams abort cleanly when navigating between routes
      if (req.url().includes("/api/v1/stream/") && errText === "net::ERR_ABORTED") {
        return;
      }
      failedNetwork.push(`[${req.url()}] ${errText}`);
    });

    for (const route of ROUTES) {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      // Wait up to 8s for any loading skeletons (.animate-pulse) to resolve
      await expect
        .poll(async () => await page.locator(".animate-pulse").count(), {
          timeout: 8_000,
          message: `Skeleton loader stayed active past 8s on ${route}`,
        })
        .toBe(0);
    }

    expect(pageErrors, `Page errors: ${pageErrors.join("\n")}`).toEqual([]);
    expect(
      consoleErrors.filter((e) => !e.includes("401")),
      `Unexpected console errors: ${consoleErrors.join("\n")}`
    ).toEqual([]);
    expect(failedNetwork, `Failed network requests: ${failedNetwork.join("\n")}`).toEqual([]);
  });

  test("landing page has no RELIANCE chip and loads live AAPL, MSFT, NVDA previews", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByRole("button", { name: "RELIANCE" })).toHaveCount(0);

    for (const ticker of ["AAPL", "MSFT", "NVDA"]) {
      await page.getByRole("button", { name: ticker, exact: true }).click();
      await expect(page.locator(".animate-pulse")).toHaveCount(0, { timeout: 8_000 });
      await expect(page.getByText(/CIK \d{10}/)).toBeVisible({ timeout: 8_000 });
    }
  });

  test("company pages AAPL, MSFT, NVDA render SEC EDGAR filings and Python ratios with no paid keys", async ({
    page,
  }) => {
    for (const ticker of ["AAPL", "MSFT", "NVDA"]) {
      await page.goto(`/company/${ticker}`);
      await expect(page.locator(".animate-pulse")).toHaveCount(0, { timeout: 8_000 });
      await expect(page.getByRole("heading", { name: ticker })).toBeVisible();
      await expect(page.getByText(/CIK \d{10}/)).toBeVisible();
      await expect(page.getByText("Gross Margin")).toBeVisible();
      await expect(page.getByText("Operating Margin")).toBeVisible();

      // Switch to Financials tab and verify XBRL table renders
      await page.getByRole("tab", { name: "Financials" }).click();
      await expect(page.locator(".animate-pulse")).toHaveCount(0, { timeout: 8_000 });
      await expect(page.getByText("Line Item (Source: SEC XBRL)")).toBeVisible();

      // Switch to Filings tab and verify sec.gov links render
      await page.getByRole("tab", { name: "Filings" }).click();
      await expect(page.locator(".animate-pulse")).toHaveCount(0, { timeout: 8_000 });
      await expect(page.getByRole("link", { name: /Open Filing/i }).first()).toBeVisible();
    }
  });

  test("watchlist persists AAPL and SSE stream is active (never stuck on IDLE)", async ({
    page,
  }) => {
    await page.goto("/company/AAPL");
    await expect(page.locator(".animate-pulse")).toHaveCount(0, { timeout: 8_000 });

    const statusBadge = page.getByTestId("sse-status-badge");
    await expect(statusBadge).toBeVisible({ timeout: 8_000 });
    await expect(statusBadge).not.toHaveText(/IDLE/i);

    const addInput = page.getByLabel("Add ticker to watchlist");
    await addInput.fill("AAPL");
    await page.getByLabel("Add to watchlist").click();
    const watchlist = page.getByTestId("watchlist-panel");
    await expect(watchlist.getByRole("link", { name: /AAPL/ })).toBeVisible({
      timeout: 8_000,
    });

    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(watchlist.getByRole("link", { name: /AAPL/ })).toBeVisible({
      timeout: 8_000,
    });
  });

  test("providers and admin routes show real status or explicit auth/error state within 8s", async ({
    page,
  }) => {
    await page.goto("/providers");
    await expect(page.locator(".animate-pulse")).toHaveCount(0, { timeout: 8_000 });
    await expect(page.getByRole("heading", { name: "SEC EDGAR" })).toBeVisible();
    await expect(page.getByText(/CONNECTED/i).first()).toBeVisible();

    await page.goto("/admin");
    await expect(page.locator(".animate-pulse")).toHaveCount(0, { timeout: 8_000 });
    await expect(
      page.getByText(/Administrator Authentication Required|Protected Administration Console/i)
    ).toBeVisible();
  });

  test("failed provider request shows named error cause and working Retry button within 8s", async ({
    page,
  }) => {
    let failFirst = true;
    await page.route("**/api/v1/companies/AAPL/metrics*", async (route) => {
      if (failFirst) {
        failFirst = false;
        await route.fulfill({
          status: 429,
          contentType: "application/json",
          body: JSON.stringify({ detail: "Provider rate limit reached" }),
        });
      } else {
        await route.continue();
      }
    });

    await page.goto("/company/AAPL");
    await expect(page.getByText(/Provider Rate Limit Reached/i).first()).toBeVisible({
      timeout: 8_000,
    });
    await page.getByRole("button", { name: /Retry/i }).first().click();
    await expect(page.getByText("Gross Margin")).toBeVisible({ timeout: 8_000 });
  });
});
