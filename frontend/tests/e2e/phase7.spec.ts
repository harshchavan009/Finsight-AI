import { expect, test } from "@playwright/test";

test.describe("Phase 7: Analyst Run Theatre, HITL Verification, Reports Versioning & PDF Sharing", () => {
  test("launches live AAPL agent run with HITL pause, inspects node diagram, approves resume, replays run, and compiles PDF", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/analyst", { waitUntil: "networkidle" });

    // Confirm no stuck loading skeletons beyond 8s
    await expect
      .poll(async () => await page.locator(".animate-pulse").count(), { timeout: 8_000 })
      .toBe(0);

    // Enable HITL pause checkpoint and launch live AAPL multi-agent run
    const checkbox = page.getByLabel("Pause at Human Review Gate");
    await checkbox.check();
    await expect(checkbox).toBeChecked();

    await page.getByRole("button", { name: /Launch/i }).click();

    await expect(page).toHaveURL(/\/analyst\/run_/);
    await expect(page.locator('[data-shell-mode="theatre"]')).toBeVisible();
    await expect(page.getByTestId("agent-graph-diagram")).toBeVisible();

    // Wait for LangGraph run to pause at Human Review Gate
    await expect(page.getByTestId("theatre-run-status")).toHaveText("paused_for_review", {
      timeout: 30_000,
    });

    await expect(page.getByTestId("theatre-node-orchestrator")).toHaveAttribute(
      "data-node-status",
      "completed"
    );
    await expect(page.getByTestId("theatre-node-human_review")).toHaveAttribute(
      "data-node-status",
      "paused"
    );

    // Enter optional reviewer guidance and approve resume
    const reviewerInput = page.getByLabel("Reviewer notes");
    await reviewerInput.fill("Confirm Python margin audit before finalizing draft.");
    await page.getByRole("button", { name: "Approve & Continue to Synthesis" }).click();

    // Wait for Verification Gate completion
    await expect(page.getByTestId("theatre-run-status")).toHaveText("completed", {
      timeout: 30_000,
    });
    await expect(page.getByTestId("theatre-node-verification")).toHaveAttribute(
      "data-node-status",
      "completed"
    );
    await expect(page.getByText("Verification Agent Audit")).toBeVisible();

    // Compile a report version from this verified run and confirm Export PDF link points to valid PDF endpoint
    await page.getByRole("button", { name: "Save Report Version" }).click();
    const pdfLink = page.getByRole("link", { name: "Export PDF" });
    await expect(pdfLink).toBeVisible({ timeout: 20_000 });
    const pdfHref = await pdfLink.getAttribute("href");
    expect(pdfHref).toBeTruthy();

    const pdfResp = await page.request.get(pdfHref!);
    expect(pdfResp.status()).toBe(200);
    expect(pdfResp.headers()["content-type"]).toContain("application/pdf");

    // Replay the completed run -> verify new run route loads in theatre
    const initialRunUrl = page.url();
    await page.getByRole("button", { name: "Replay Run" }).click();
    await expect
      .poll(() => page.url(), { timeout: 15_000 })
      .not.toBe(initialRunUrl);
    await expect(page).toHaveURL(/\/analyst\/run_/);
    await expect(page.getByTestId("agent-graph-diagram")).toBeVisible();
  });

  test("compiles versioned report in Reports Library, creates & visits share link, downloads shared PDF, and revokes token", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/reports", { waitUntil: "networkidle" });

    await expect
      .poll(async () => await page.locator(".animate-pulse").count(), { timeout: 8_000 })
      .toBe(0);

    // Compile a fresh AAPL version directly in Reports Library and wait for list refresh
    const tickerInput = page.getByLabel("US ticker to compile report for");
    await tickerInput.fill("AAPL");
    const createReportPromise = page.waitForResponse(
      (res) => res.url().includes("/api/v1/companies/AAPL/reports") && res.request().method() === "POST"
    );
    await page.getByRole("button", { name: "Compile New Version" }).click();
    const createReportResp = await createReportPromise;
    expect(createReportResp.status()).toBe(201);
    const createdReport = (await createReportResp.json()) as { report_id: string };

    const targetCard = page.locator("article", { hasText: createdReport.report_id });
    await expect(targetCard).toBeVisible({ timeout: 25_000 });
    await expect(targetCard.getByText(/v\d+/)).toBeVisible();

    // Create a private share link on that exact compiled report
    await targetCard.getByRole("button", { name: "Create Share Link" }).click();
    const shareLink = targetCard.locator('a[href^="/reports/shared/"]').first();
    await expect(shareLink).toBeVisible({ timeout: 10_000 });
    const sharePath = await shareLink.getAttribute("href");
    expect(sharePath).toBeTruthy();

    // Open shared report URL in read-only view and check PDF export
    await page.goto(sharePath!, { waitUntil: "networkidle" });
    await expect(page.getByText(/Shared Verified Research Dossier/i)).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByText(/Deterministic Metrics Ledger/i)).toBeVisible();
    await expect(page.getByText(/Verification Audit:/i)).toBeVisible();

    const sharedPdfLink = page.getByRole("link", { name: "Export PDF" });
    const sharedPdfHref = await sharedPdfLink.getAttribute("href");
    expect(sharedPdfHref).toBeTruthy();
    const sharedPdfResp = await page.request.get(sharedPdfHref!);
    expect(sharedPdfResp.status()).toBe(200);
    expect(sharedPdfResp.headers()["content-type"]).toContain("application/pdf");

    // Return to /reports and revoke the token on the exact same report card
    await page.goto("/reports", { waitUntil: "networkidle" });
    const sameCard = page.locator("article", { hasText: createdReport.report_id });
    await expect(sameCard).toBeVisible({ timeout: 10_000 });
    await sameCard.getByRole("button", { name: "Manage Shares" }).click();
    await sameCard.getByRole("button", { name: "Revoke" }).first().click();
    await expect(sameCard.getByText(/REVOKED/)).toBeVisible({ timeout: 10_000 });

    // Confirm revoked share URL reports unavailable cleanly
    await page.goto(sharePath!, { waitUntil: "domcontentloaded" });
    await expect(page.getByText("Shared Report Unavailable")).toBeVisible({ timeout: 10_000 });
  });
});
