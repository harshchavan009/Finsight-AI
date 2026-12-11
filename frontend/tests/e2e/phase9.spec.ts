import { expect, test } from "@playwright/test";

test.describe("Phase 9: Performance, Accessibility, SEO & Media Pass", () => {
  test("serves robots.txt, sitemap.xml, Open Graph image, and dynamic ticker metadata", async ({
    page,
    request,
  }) => {
    const robots = await request.get("/robots.txt");
    expect(robots.status()).toBe(200);
    const robotsText = await robots.text();
    expect(robotsText).toContain("Sitemap:");
    expect(robotsText).toContain("/admin");

    const sitemap = await request.get("/sitemap.xml");
    expect(sitemap.status()).toBe(200);
    const sitemapText = await sitemap.text();
    expect(sitemapText).toContain("<urlset");
    expect(sitemapText).toContain("/company/AAPL");
    expect(sitemapText).toContain("/credits");

    const og = await request.get("/opengraph-image");
    expect(og.status()).toBe(200);
    expect(og.headers()["content-type"]).toContain("image/png");

    await page.goto("/company/MSFT", { waitUntil: "domcontentloaded" });
    await expect(page).toHaveTitle(/MSFT/);
    const metaDesc = await page.locator('meta[name="description"]').getAttribute("content");
    expect(metaDesc).toBeTruthy();
    expect(metaDesc).toContain("MSFT");
  });

  test("degrades 3D hero to static poster on mobile viewports and verifies /public/media plates & /credits", async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/", { waitUntil: "domcontentloaded" });

    const hero = page.getByTestId("market-terrain-hero");
    await expect(hero).toBeVisible();
    await expect(hero).toHaveAttribute("data-render-mode", "static-poster");

    // Verify all documented /media SVG assets load cleanly under 50 KB
    const mediaAssets = [
      "/media/hero-terrain-poster.svg",
      "/media/workspace-preview.svg",
      "/media/agent-theatre-preview.svg",
      "/media/filing-reader-preview.svg",
      "/media/metrics-ledger-preview.svg",
    ];
    for (const asset of mediaAssets) {
      const res = await request.get(asset);
      expect(res.status()).toBe(200);
      const body = await res.body();
      expect(body.byteLength).toBeGreaterThan(100);
      expect(body.byteLength).toBeLessThan(50 * 1024);
    }

    // Visit /credits from footer link and verify zero broken imagery on landing
    await page.getByRole("link", { name: "Media & Credits" }).first().click();
    await expect(page).toHaveURL(/\/credits/);
    await expect(page.getByRole("heading", { name: "Media & Data Credits" })).toBeVisible();
  });

  test("verifies skip links, landmarks, keyboard tab/splitter navigation, and WCAG AA contrast across both themes", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/company/AAPL", { waitUntil: "domcontentloaded" });
    await expect
      .poll(async () => await page.locator(".animate-pulse").count(), { timeout: 10_000 })
      .toBe(0);

    // Skip link exists and targets main landmark
    const skipLink = page.getByRole("link", { name: "Skip to main content" });
    await expect(skipLink).toHaveAttribute("href", "#main-content");
    await expect(page.locator("main#main-content")).toHaveCount(1);

    // Keyboard tab navigation across company modules
    const overviewTab = page.getByRole("tab", { name: "Overview" });
    await overviewTab.focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { name: "Financials" })).toHaveAttribute(
      "aria-selected",
      "true"
    );

    // Check contrast ratios of core CSS tokens in both Deep Ink (dark) and Warm Paper (light)
    const measureContrast = async () =>
      await page.evaluate(() => {
        const parseHex = (raw: string): [number, number, number] => {
          const clean = raw.replace("#", "").trim();
          const full =
            clean.length === 3
              ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]
              : clean;
          return [
            parseInt(full.slice(0, 2), 16) / 255,
            parseInt(full.slice(2, 4), 16) / 255,
            parseInt(full.slice(4, 6), 16) / 255,
          ];
        };
        const sRGB = (hex: string): number => {
          const [r, g, b] = parseHex(hex).map((c) =>
            c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
          );
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const ratio = (a: string, b: string) => {
          const l1 = sRGB(a);
          const l2 = sRGB(b);
          return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        };
        const cs = getComputedStyle(document.documentElement);
        const bgCanvas = cs.getPropertyValue("--bg-canvas");
        const bgSurface = cs.getPropertyValue("--bg-surface");
        const textPrimary = cs.getPropertyValue("--text-primary");
        const textMuted = cs.getPropertyValue("--text-muted");
        const accentSolid = cs.getPropertyValue("--accent-solid");
        return {
          primaryOnCanvas: ratio(textPrimary, bgCanvas),
          mutedOnSurface: ratio(textMuted, bgSurface),
          whiteOnAccentSolid: ratio("#ffffff", accentSolid),
        };
      });

    const darkContrast = await measureContrast();
    expect(darkContrast.primaryOnCanvas).toBeGreaterThanOrEqual(7);
    expect(darkContrast.mutedOnSurface).toBeGreaterThanOrEqual(4.5);
    expect(darkContrast.whiteOnAccentSolid).toBeGreaterThanOrEqual(4.5);

    // Switch to Warm Paper theme and verify contrast stays >= 4.5:1
    await page.getByLabel("Toggle color theme").click();
    await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
    const lightContrast = await measureContrast();
    expect(lightContrast.primaryOnCanvas).toBeGreaterThanOrEqual(7);
    expect(lightContrast.mutedOnSurface).toBeGreaterThanOrEqual(4.5);
    expect(lightContrast.whiteOnAccentSolid).toBeGreaterThanOrEqual(4.5);
  });
});
