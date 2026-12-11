import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";

test.describe("Phase 8: Alerts Engine, Notifications Bell, Settings, Status & Admin Console", () => {
  test("creates & evaluates AAPL SEC filing alert, updates TopNav notification bell, persists settings, and checks /status", async ({
    page,
  }) => {
    const email = `p8-alerts-${Date.now()}@finsight.test`;
    const pw1 = "StrongPassword123!";
    const pw2 = "UpdatedPassword456!";

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/login", { waitUntil: "networkidle" });

    // Register a fresh analyst user via live UI
    await page.getByRole("button", { name: "Register", exact: true }).click();
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password (min 10 chars)").fill(pw1);
    await page.locator('form button[type="submit"]').first().click();
    await expect(page).toHaveURL(/\/(watchlists|admin)/, { timeout: 15_000 });
    await page.goto("/watchlists", { waitUntil: "networkidle" });

    // Create a New SEC Filing alert rule for AAPL with In-App Bell + Email
    await page.getByLabel("Alert rule ticker").fill("AAPL");
    await page.getByLabel("Alert condition type").selectOption("new_filing");
    await page.getByLabel("Email Delivery (SMTP if configured)").check();
    await page.getByRole("button", { name: "Create Alert Rule" }).click();

    const ruleCard = page.locator('[data-testid^="alert-rule-"]', { hasText: "AAPL" }).first();
    await expect(ruleCard).toBeVisible({ timeout: 10_000 });

    // Evaluate immediately against live SEC EDGAR filings
    await ruleCard.getByRole("button", { name: "Evaluate Now" }).click();
    await expect(page.getByText(/Alert triggered \(SEC EDGAR/i)).toBeVisible({
      timeout: 15_000,
    });

    // TopNav notification bell shows unread badge and lists the triggered notification
    const bellBtn = page.getByTestId("notifications-bell-btn");
    await expect(bellBtn).toBeVisible();
    await expect(page.getByTestId("notifications-unread-badge")).toBeVisible({ timeout: 10_000 });
    await bellBtn.click();

    const notifDialog = page.getByRole("dialog", { name: "In-app alert notifications" });
    await expect(notifDialog).toBeVisible();
    await expect(notifDialog.getByText(/AAPL/)).toBeVisible();
    await expect(notifDialog.getByText(/Email:/)).toBeVisible();

    await notifDialog.getByRole("button", { name: "Mark All Read" }).click();
    await expect(page.getByTestId("notifications-unread-badge")).toHaveCount(0, {
      timeout: 10_000,
    });
    await page.keyboard.press("Escape");

    // Clean up test alert rule
    await ruleCard.locator('button[aria-label^="Delete alert rule"]').click();

    // Verify Settings preferences, password change, and personal notes persistence
    await page.goto("/settings", { waitUntil: "networkidle" });
    const emailPref = page.getByLabel("Enable email alert notifications");
    await expect(emailPref).toBeChecked();
    await emailPref.uncheck();
    await expect(emailPref).not.toBeChecked({ timeout: 10_000 });

    await page.getByLabel("Current password").fill(pw1);
    await page.getByLabel("New password").fill(pw2);
    await page.getByRole("button", { name: "Update Password" }).click();
    await expect(page.getByText("Password updated cleanly.")).toBeVisible({ timeout: 10_000 });

    await page.getByLabel("Personal note ticker").fill("MSFT");
    await page.getByLabel("Personal note heading").fill("Cloud Margin Check");
    await page.getByLabel("Personal note body").fill("Monitoring Azure capex cadence.");
    await page.getByRole("button", { name: "Save Note" }).click();
    await expect(page.getByText("Cloud Margin Check")).toBeVisible({ timeout: 10_000 });

    // Check public /status coverage disclosures & health within 8s
    await page.goto("/status", { waitUntil: "domcontentloaded" });
    await expect
      .poll(async () => await page.locator(".animate-pulse").count(), { timeout: 8_000 })
      .toBe(0);
    await expect(page.getByText("Data Coverage, Latency & Rate-Limit Disclosures")).toBeVisible();
    await expect(page.getByText("SEC EDGAR (Official)")).toBeVisible();
  });

  test("enforces 403 RBAC for analyst on /admin and renders telemetry, workers & user management for admin", async ({
    page,
  }) => {
    const adminEmail = `p8-admin-${Date.now()}@finsight.test`;
    const memberEmail = `p8-member-${Date.now()}@finsight.test`;
    const pw = "StrongPassword123!";

    await page.setViewportSize({ width: 1440, height: 900 });

    // Register a regular analyst member first via API context
    const regMember = await page.request.post("http://localhost:8000/api/v1/auth/register", {
      data: { email: memberEmail, password: pw },
    });
    expect(regMember.status()).toBe(201);

    // Register main user via UI (defaults to analyst)
    await page.goto("/login", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Register", exact: true }).click();
    await page.getByLabel("Email", { exact: true }).fill(adminEmail);
    await page.getByLabel("Password (min 10 chars)").fill(pw);
    await page.locator('form button[type="submit"]').first().click();
    await expect(page).toHaveURL(/\/(watchlists|admin)/, { timeout: 15_000 });

    // Analyst denied on /admin
    await page.goto("/admin", { waitUntil: "networkidle" });
    await expect(page.getByText("Access Denied (403)")).toBeVisible({ timeout: 8_000 });

    // Elevate test user cleanly in PostgreSQL to verify full Admin Console
    execFileSync("docker", [
      "compose",
      "exec",
      "-T",
      "postgres",
      "psql",
      "-U",
      "finsight",
      "-d",
      "finsight",
      "-c",
      `UPDATE users SET role = 'admin' WHERE email = '${adminEmail}';`,
    ]);

    await page.reload({ waitUntil: "networkidle" });
    await expect(page.getByText("Protected Administration Console")).toBeVisible({
      timeout: 8_000,
    });
    await expect(page.getByText("Background Workers & Agent Queue")).toBeVisible();
    await expect(page.getByText("AlertEvaluatorService")).toBeVisible();
    await expect(page.getByText("Redis Rate-Limit Telemetry")).toBeVisible();

    const memberRow = page.getByTestId(`admin-user-row-${memberEmail}`);
    await expect(memberRow).toBeVisible({ timeout: 8_000 });
    await memberRow.getByRole("button", { name: "Make Admin" }).click();
    await expect(memberRow.getByRole("button", { name: "Set Analyst" })).toBeVisible({
      timeout: 8_000,
    });
  });
});
