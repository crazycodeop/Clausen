import { expect, test } from "@playwright/test";

const API_BASE = process.env.E2E_API_URL || "http://localhost:8000/api/v1";
const MAILPIT_BASE = process.env.E2E_MAILPIT_URL || "http://localhost:8025";

async function registerVerifiedUser(request, prefix, orgName) {
  const email = `${prefix}_${Date.now()}_${Math.floor(Math.random() * 10000)}@example.com`;
  const password = "StrongPassword123!";
  const reg = await request.post(`${API_BASE}/auth/register`, {
    data: {
      full_name: `${prefix} User`,
      email,
      password,
      organization_name: orgName,
    },
  });
  expect(reg.status()).toBe(201);
  const regBody = await reg.json();

  const msgs = await (
    await request.get(`${MAILPIT_BASE}/api/v1/search?query=to:${encodeURIComponent(email)}`)
  ).json();
  expect(msgs.messages?.length).toBeGreaterThan(0);
  const msgDetail = await (
    await request.get(`${MAILPIT_BASE}/api/v1/message/${msgs.messages[0].ID}`)
  ).json();
  const tokenMatch = (msgDetail.Text || msgDetail.HTML || "").match(/token=([A-Za-z0-9_.\-]+)/);
  expect(tokenMatch).not.toBeNull();

  const verify = await request.post(`${API_BASE}/auth/verify-email`, {
    data: { token: tokenMatch[1] },
  });
  expect(verify.status()).toBe(200);

  return { email, password, orgId: regBody.organization.id };
}

test.describe("PactForge CLM E2E Critical Journeys", () => {
  test("public SEO routes, auth registration -> Mailpit verify -> login -> workspace navigation -> CRM -> contract -> AI -> signatures -> cross-tenant isolation", async ({
    page,
    request,
  }) => {
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));
    // 1. Public SEO & security center pages
    await page.goto("/");
    await expect(page.locator("body")).toContainText(/PactForge/i);
    await page.goto("/security");
    await expect(page.locator("body")).toContainText(/Security/i);

    const robots = await request.get("/robots.txt");
    expect(robots.status()).toBe(200);
    const sitemap = await request.get("/sitemap.xml");
    expect(sitemap.status()).toBe(200);

    // 2. Register Org A + verify via Mailpit
    const orgA = await registerVerifiedUser(request, "e2ea", `Acme E2E ${Date.now()}`);
    const orgB = await registerVerifiedUser(request, "e2eb", `Beta E2E ${Date.now()}`);

    // 3. UI Login as Org A user
    await page.goto("/login");
    await page.fill('input[type="email"]', orgA.email);
    await page.fill('input[type="password"]', orgA.password);
    await page.click('button[type="submit"]');
    await page.waitForURL("**/dashboard", { timeout: 20000 });
    await expect(
      page.getByRole("heading", { name: "Executive Dashboard", exact: true })
    ).toBeVisible();

    // 4. Create Counterparty via UI
    await page.goto("/counterparties");
    await expect(page.getByRole("heading", { name: "Counterparties CRM" })).toBeVisible();
    await page.getByRole("button", { name: /New Counterparty/i }).click();
    await page.fill('input[placeholder*="Acme"]', "Northstar Supplies Pvt Ltd");
    await page.getByRole("button", { name: /Create Counterparty/i }).click();
    await expect(page.getByRole("link", { name: "Northstar Supplies Pvt Ltd" })).toBeVisible({
      timeout: 10000,
    });

    // 5. Create Contract & navigate to detail workspace
    await page.goto("/contracts");
    await page.getByRole("button", { name: /New Contract/i }).click();
    await page.fill('input[placeholder*="Master Cloud Services"]', "Northstar E2E MSA");
    await page.getByRole("button", { name: /Create Contract/i }).click();
    await expect(page.getByText("Northstar E2E MSA")).toBeVisible({ timeout: 10000 });
    await page.getByText("Northstar E2E MSA").first().click();
    await page.waitForURL("**/contracts/**");
    const contractUrl = page.url();
    const contractId = contractUrl.split("/contracts/")[1].split("?")[0];

    // 6. Open AI Intelligence drawer & run metadata extraction (stays unreviewed until human verify)
    await page.getByRole("button", { name: /AI Assist/i }).click();
    await page.getByRole("button", { name: /Extract Metadata/i }).click();
    await expect(page.getByText("unreviewed", { exact: true })).toBeVisible({ timeout: 10000 });
    await page.getByRole("button", { name: /Verify & Apply/i }).click();
    await expect(page.getByText("verified", { exact: true })).toBeVisible({ timeout: 10000 });

    // 7. Navigate to Signatures, Reports, AI & Integrations routes cleanly
    await page.goto("/signatures");
    await expect(
      page.getByRole("heading", { name: "Signature Envelopes", exact: true })
    ).toBeVisible();

    await page.goto("/ai");
    await expect(
      page.getByRole("heading", { name: "AI Legal Assistant & Playbooks", exact: true })
    ).toBeVisible();

    await page.goto("/reports");
    await expect(
      page.getByRole("heading", { name: "Exports, Saved Views & Audit Logs", exact: true })
    ).toBeVisible();
    await page.getByRole("button", { name: /Generate Report/i }).click();
    await expect(page.getByRole("link", { name: /Download/i }).first()).toBeVisible({
      timeout: 10000,
    });

    await page.goto("/integrations");
    await expect(
      page.getByRole("heading", { name: "Credential Vault & Webhooks", exact: true })
    ).toBeVisible();

    await page.goto("/workflows");
    await expect(page.locator("body")).toContainText(/Workflow/i);
    await page.goto("/renewals");
    await expect(page.locator("body")).toContainText(/Renewal/i);
    await page.goto("/templates");
    await expect(page.locator("body")).toContainText(/Template/i);
    await page.goto("/documents");
    await expect(page.locator("body")).toContainText(/Document/i);
    await page.goto("/approvals");
    await expect(page.locator("body")).toContainText(/Approval/i);
    await page.goto("/settings");
    await expect(page.locator("body")).toContainText(/Settings|Organization/i);

    expect(pageErrors).toEqual([]);

    // 8. Cross-Tenant Isolation Check: login Org B via API and confirm Org A contract is 404
    const loginB = await request.post(`${API_BASE}/auth/login`, {
      data: { email: orgB.email, password: orgB.password },
    });
    expect(loginB.status()).toBe(200);
    const tokenB = (await loginB.json()).access_token;
    const crossGet = await request.get(`${API_BASE}/contracts/${contractId}`, {
      headers: {
        Authorization: `Bearer ${tokenB}`,
        "X-Organization-Id": orgB.orgId,
      },
    });
    expect(crossGet.status()).toBe(404);
  });
});
