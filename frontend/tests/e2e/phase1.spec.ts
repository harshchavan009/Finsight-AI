import { expect, test } from "@playwright/test";

const PHASE1_ROUTES = [
  "/",
  "/markets",
  "/screener",
  "/compare",
  "/calendar/earnings",
  "/calendar/economic",
  "/watchlists",
  "/reports",
  "/analyst",
  "/settings",
  "/status",
  "/providers",
  "/admin",
  "/login",
  "/privacy",
  "/terms",
];

test.describe("Phase 1: Analyst's Desk Design System, Per-Route Shells & Navigation", () => {
  test("per-route shell modes differentiate cleanly with zero stuck skeletons or em dashes", async ({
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

    const expectedModes: Array<[string, string, boolean]> = [
      ["/", "editorial", false],
      ["/company/AAPL", "workspace", true],
      ["/markets", "terminal", false],
      ["/screener", "terminal", false],
      ["/reports", "theatre", false],
      ["/providers", "utility", false],
    ];

    for (const [route, mode, expectWatchlistOpen] of expectedModes) {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      await expect(page.locator(`[data-shell-mode="${mode}"]`)).toBeVisible({ timeout: 8_000 });
      await expect
        .poll(async () => await page.locator(".animate-pulse").count(), { timeout: 8_000 })
        .toBe(0);
      await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});

      const watchlistCount = await page.getByTestId("watchlist-panel").count();
      expect(watchlistCount, `Watchlist presence mismatch on ${route}`).toBe(
        expectWatchlistOpen ? 1 : 0
      );

      const bodyText = await page.locator("body").innerText();
      expect(bodyText, `Found forbidden em dash on ${route}`).not.toContain("\u2014");
    }

    expect(pageErrors).toEqual([]);
    expect(consoleErrors.filter((e) => !e.includes("401"))).toEqual([]);
    expect(failedNetwork).toEqual([]);
  });

  test("all Phase 1 navigation routes resolve within 8s cleanly", async ({ page }) => {
    for (const route of PHASE1_ROUTES) {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      await expect
        .poll(async () => await page.locator(".animate-pulse").count(), {
          timeout: 8_000,
          message: `Skeleton stayed active past 8s on ${route}`,
        })
        .toBe(0);
    }
  });

  test("typography tokens, Paper vs Deep Ink theme switch, and zero pill buttons", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator(".animate-pulse")).toHaveCount(0, { timeout: 8_000 });

    const typography = await page.evaluate(() => {
      const h1 = document.querySelector("h1");
      const h1Font = h1 ? getComputedStyle(h1).fontFamily : "";
      const bodyBgDark = getComputedStyle(document.body).backgroundColor;
      const pillButtons = [...document.querySelectorAll("button, a")]
        .filter((el) => {
          const rect = el.getBoundingClientRect();
          const radius = parseFloat(getComputedStyle(el).borderTopLeftRadius || "0");
          return rect.height > 18 && rect.height < 60 && radius >= rect.height / 2;
        })
        .map((el) => el.textContent?.trim());
      return { h1Font, bodyBgDark, pillButtons };
    });

    expect(typography.h1Font.toLowerCase()).toMatch(/newsreader|serif/);
    expect(typography.bodyBgDark).toBe("rgb(11, 13, 17)");
    expect(typography.pillButtons).toEqual([]);

    // Toggle to Warm Paper light theme
    await page.getByRole("button", { name: "Toggle color theme" }).click();
    const paperBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(paperBg).toBe("rgb(250, 248, 245)");

    // Switch back to Deep Ink dark theme
    await page.getByRole("button", { name: "Toggle color theme" }).click();
    const darkAgain = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(darkAgain).toBe("rgb(11, 13, 17)");
  });

  test("Cmd+K palette tracks recent tickers, searches live SEC EDGAR, and Account menu + 404 work", async ({
    page,
  }) => {
    await page.goto("/company/AAPL");
    await expect(page.locator(".animate-pulse")).toHaveCount(0, { timeout: 8_000 });

    // Open Command Palette and verify AAPL appears under Recent & Quick Workspaces
    await page.getByRole("button", { name: "Open ticker command palette" }).click();
    await expect(page.getByRole("dialog", { name: "Ticker search command palette" })).toBeVisible();
    await expect(page.getByText("Recent & Quick Workspaces")).toBeVisible();

    const searchBox = page.getByLabel("Search ticker or company");
    await searchBox.fill("MSFT");
    await expect(page.getByRole("button", { name: /MSFT.*Microsoft/i }).first()).toBeVisible({
      timeout: 8_000,
    });
    await page.getByRole("button", { name: /MSFT.*Microsoft/i }).first().click();
    await expect(page).toHaveURL(/\/company\/MSFT/);

    // Account Menu dropdown has real links
    await page.getByRole("button", { name: "Open account menu" }).click();
    const menu = page.getByRole("menu", { name: "Account and platform links" });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: "Settings" })).toBeVisible();
    await menu.getByRole("menuitem", { name: "Settings" }).click();
    await expect(page).toHaveURL(/\/settings/);

    // Custom 404 page
    await page.goto("/non-existent-financial-route-xyz", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/HTTP 404/i)).toBeVisible();
    await expect(page.getByRole("link", { name: /Return Home/i })).toBeVisible();
  });

  test("mobile viewport opens drawer navigation without layout overflow", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/markets");
    await expect(page.locator(".animate-pulse")).toHaveCount(0, { timeout: 8_000 });

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(overflow).toBe(false);

    await page.getByRole("button", { name: "Open mobile navigation" }).click();
    await expect(page.getByRole("navigation", { name: "Mobile Navigation" })).toBeVisible();
    await page.getByRole("button", { name: "Close mobile menu" }).click();
  });

  test("TopNav links all resolve cleanly with zero dead href='#' anchors", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".animate-pulse")).toHaveCount(0, { timeout: 8_000 });

    const navHrefs = await page.evaluate(() =>
      [...document.querySelectorAll('nav[aria-label="Primary Navigation"] a')].map((el) =>
        el.getAttribute("href")
      )
    );
    expect(navHrefs.length).toBeGreaterThanOrEqual(8);

    for (const href of navHrefs) {
      expect(href).toBeTruthy();
      expect(href).not.toBe("#");
      await page.goto(href as string, { waitUntil: "domcontentloaded" });
      await expect
        .poll(async () => await page.locator(".animate-pulse").count(), { timeout: 8_000 })
        .toBe(0);
      await expect(page.locator("h1").first()).toBeVisible({ timeout: 8_000 });

      const deadAnchors = await page.evaluate(() =>
        [...document.querySelectorAll("a")]
          .filter((a) => !a.getAttribute("href") || a.getAttribute("href") === "#")
          .map((a) => a.textContent?.trim())
      );
      expect(deadAnchors, `Dead anchors on ${href}`).toEqual([]);
    }
  });
});
