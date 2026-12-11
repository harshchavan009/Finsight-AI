import { expect, test } from "@playwright/test";

test.describe("Phase 2: Landing Page, Data-Driven 3D Hero, Live Strip & Media Credits", () => {
  test("landing renders full-bleed hero, live market strip, walkthrough plates, and /credits cleanly", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    const failedNetwork: string[] = [];

    page.on("pageerror", (err) => pageErrors.push(`[${page.url()}] ${err.message}`));
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(`[${page.url()}] ${msg.text()}`);
    });
    page.on("requestfailed", (req) => {
      const errText = req.failure()?.errorText || "failed";
      if (req.url().includes("/api/v1/stream/") && errText === "net::ERR_ABORTED") return;
      failedNetwork.push(`[${req.url()}] ${errText}`);
    });

    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect
      .poll(async () => await page.locator(".animate-pulse").count(), { timeout: 8_000 })
      .toBe(0);

    // 3D hero mounted and populated from live /api/v1/market/strip
    const hero = page.getByTestId("market-terrain-hero");
    await expect(hero).toBeVisible();
    const sig = await hero.getAttribute("data-geometry-signature");
    expect(sig).toBeTruthy();
    expect(sig).not.toBe("empty");

    // Live Market Strip displays SEC EDGAR or FMP items with links & sources
    const strip = page.getByTestId("live-market-strip");
    await expect(strip).toBeVisible();
    await expect(strip.getByText(/sec_edgar_xbrl|fmp_sector_performance/i).first()).toBeVisible();

    // Walkthrough SVG media plates all load without broken images
    const imgStates = await page.evaluate(() =>
      [...document.querySelectorAll("img")].map((img) => ({
        src: img.getAttribute("src"),
        complete: img.complete,
        width: img.naturalWidth,
      }))
    );
    expect(imgStates.length).toBeGreaterThanOrEqual(4);
    for (const img of imgStates) {
      expect(img.complete, `Broken image ${img.src}`).toBe(true);
    }

    // Hero motion toggle switches between webgl-3d and static-poster
    await expect(hero).toHaveAttribute("data-render-mode", "webgl-3d");
    await page.getByTestId("hero-motion-toggle").click();
    await expect(hero).toHaveAttribute("data-render-mode", "static-poster");
    await page.getByTestId("hero-motion-toggle").click();
    await expect(hero).toHaveAttribute("data-render-mode", "webgl-3d");

    // Credits page resolves in editorial shell
    await page.goto("/credits", { waitUntil: "domcontentloaded" });
    await expect(page.locator('[data-shell-mode="editorial"]')).toBeVisible();
    await expect(page.getByRole("heading", { name: "Media & Data Credits" })).toBeVisible();
    await expect(page.getByText("/media/workspace-preview.svg")).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(consoleErrors.filter((e) => !e.includes("401"))).toEqual([]);
    expect(failedNetwork).toEqual([]);
  });

  test("3D hero geometry signature and poster visibly update when /api/v1/market/strip data changes", async ({
    page,
  }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect
      .poll(async () => await page.locator(".animate-pulse").count(), { timeout: 8_000 })
      .toBe(0);

    const hero = page.getByTestId("market-terrain-hero");
    const liveSignature = await hero.getAttribute("data-geometry-signature");
    expect(liveSignature).toBeTruthy();

    // Intercept next market/strip call with updated market prices terrain
    await page.route("**/api/v1/market/strip", async (route) => {
      const now = new Date().toISOString();
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          mode: "market_prices",
          headline: "Live US Index & Sector Performance",
          as_of: now,
          quote_notice: null,
          items: [
            {
              id: "idx-SPY",
              symbol: "SPY",
              label: "SPY ETF",
              kind: "index",
              value: 602.15,
              unit: "USD",
              delta_pct: 1.42,
              source: "fmp_quote",
              feed_type: "delayed",
              is_delayed: true,
              as_of: now,
              href: "/markets",
            },
          ],
          terrain_series: [
            {
              label: "Technology",
              code: "TEC",
              elevation: 1.12,
              raw_value: 2.8,
              unit: "percent",
              source: "fmp_sector_performance",
              as_of: now,
            },
            {
              label: "Healthcare",
              code: "HEA",
              elevation: -0.65,
              raw_value: -1.6,
              unit: "percent",
              source: "fmp_sector_performance",
              as_of: now,
            },
          ],
        }),
      });
    });

    await page.reload({ waitUntil: "domcontentloaded" });
    await expect
      .poll(async () => await page.locator(".animate-pulse").count(), { timeout: 8_000 })
      .toBe(0);

    const updatedSignature = await hero.getAttribute("data-geometry-signature");
    expect(updatedSignature).not.toEqual(liveSignature);
    expect(updatedSignature).toContain("TEC:1.120|HEA:-0.650");
    await expect(page.getByTestId("live-market-strip").getByText("SPY ETF")).toBeVisible();
  });

  test("hero respects prefers-reduced-motion: reduce by rendering static poster without canvas", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect
      .poll(async () => await page.locator(".animate-pulse").count(), { timeout: 8_000 })
      .toBe(0);

    const hero = page.getByTestId("market-terrain-hero");
    await expect(hero).toHaveAttribute("data-render-mode", "static-poster");
    await expect(page.getByTestId("market-terrain-poster")).toBeVisible();
    await expect(page.getByTestId("market-terrain-canvas")).toHaveCount(0);
  });
});
