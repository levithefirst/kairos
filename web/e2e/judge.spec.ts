import { test, expect } from "@playwright/test";

/**
 * The judge path. Against the deployed URL: KAIROS_URL=https://… npx playwright test
 * Locally: vite preview + scripts/dev-api.ts (+ scripts/sim-network.ts on anvil forks).
 */
test("hero shows a completed loop (three hashes) within 2 s, no click", async ({ page }) => {
  await page.goto("/");
  const nodes = page.getByRole("list", { name: /The loop/ }).getByRole("listitem");
  await expect(nodes).toHaveCount(3);
  for (let i = 0; i < 3; i++) {
    await expect(nodes.nth(i).getByRole("link")).toHaveAttribute("href", /(basescan|reactscan)\.(org|net)\/tx\/0x[0-9a-f]{64}/, { timeout: 2_000 });
  }
});

test("one click: a new live loop completes on screen in < 10 s", async ({ page }) => {
  await page.goto("/");
  const btn = page.getByRole("button", { name: /Skew the pool|Ready in/ });
  await expect(btn).toBeVisible();
  // wait out any cooldown left by a previous run (≤ 15 s)
  await expect(page.getByRole("button", { name: "Skew the pool" })).toBeEnabled({ timeout: 16_000 });
  const before = await page.getByRole("list", { name: /The loop/ }).getByRole("listitem").nth(0).getByRole("link").getAttribute("href").catch(() => null);
  const t0 = Date.now();
  await page.getByRole("button", { name: "Skew the pool" }).click();
  const cb = page.getByRole("list", { name: /The loop/ }).getByRole("listitem").nth(2).getByRole("link");
  await expect(async () => {
    const origin = await page.getByRole("list", { name: /The loop/ }).getByRole("listitem").nth(0).getByRole("link").getAttribute("href");
    expect(origin).not.toBe(before);
    await expect(cb).toHaveAttribute("href", /basescan\.org\/tx\/0x[0-9a-f]{64}/);
  }).toPass({ timeout: 10_000 });
  await expect(page.getByTestId("full-ms")).toContainText(/\d/);
  expect(Date.now() - t0).toBeLessThan(10_000);
});

test("fallbacks render: Basescan trigger link and recorded runs table", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: /trigger it yourself on Basescan/i })).toHaveAttribute("href", /#writeContract/);
  await expect(page.getByRole("heading", { name: /Latency/i })).toBeVisible();
});

test("no horizontal page scroll at this width", async ({ page }) => {
  await page.goto("/");
  await page.waitForTimeout(1500);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
