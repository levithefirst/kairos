import { test, expect } from "@playwright/test";

/**
 * The judge path. Against the deployed URL: KAIROS_URL=https://… npx playwright test
 * Locally: vite preview + scripts/dev-api.ts (+ scripts/sim-network.ts on anvil forks).
 */
test("hero shows the live loop with all three hashes, including the callback, no click", async ({ page }) => {
  // Wait for the live state, not the recorded fallback: the skeleton says "loading the live loop…" until /api/state answers.
  const state = page.waitForResponse((r) => r.url().includes("/api/state") && r.ok(), { timeout: 15_000 });
  await page.goto("/");
  await state;
  await expect(page.getByText("loading the live loop…")).toHaveCount(0, { timeout: 5_000 });
  const nodes = page.getByRole("list", { name: /The loop/ }).getByRole("listitem");
  await expect(nodes).toHaveCount(3);
  for (let i = 0; i < 3; i++) {
    await expect(nodes.nth(i).getByRole("link")).toHaveAttribute("href", /(basescan|reactscan)\.(org|net)\/tx\/0x[0-9a-f]{64}/, { timeout: 2_000 });
  }
  // The callback leg must be a Base tx (the vault swap), not a placeholder.
  await expect(nodes.nth(2).getByRole("link")).toHaveAttribute("href", /basescan\.org\/tx\/0x[0-9a-f]{64}/);
});

test("one click: a new live loop completes on screen in < 10 s", async ({ page }) => {
  test.setTimeout(75_000);
  await page.goto("/");
  const btn = page.getByRole("button", { name: /Skew the pool|Ready in/ });
  await expect(btn).toBeVisible();
  // wait out any cooldown left by a previous run (≤ 15 s)
  await expect(page.getByRole("button", { name: "Skew the pool" })).toBeEnabled({ timeout: 16_000 });
  const before = await page.getByRole("list", { name: /The loop/ }).getByRole("listitem").nth(0).getByRole("link").getAttribute("href").catch(() => null);
  // click() waits if a state refresh briefly turns the button into "Ready in N s" (cooldown from a previous
  // skew). Start the clock when the click has actually happened, not before the wait.
  await page.getByRole("button", { name: "Skew the pool" }).click();
  let t1 = Date.now();
  // Best-effort per-visitor limit (15 s) can catch the second project's click: wait it out once and retry.
  const limited = page.getByRole("status").filter({ hasText: /per visitor|just skewed|someone else/ });
  if (await limited.waitFor({ state: "visible", timeout: 1_500 }).then(() => true, () => false)) {
    await page.waitForTimeout(16_000);
    await expect(page.getByRole("button", { name: "Skew the pool" })).toBeEnabled({ timeout: 16_000 });
    await page.getByRole("button", { name: "Skew the pool" }).click();
    t1 = Date.now();
  }
  const cb = page.getByRole("list", { name: /The loop/ }).getByRole("listitem").nth(2).getByRole("link");
  await expect(async () => {
    const origin = await page.getByRole("list", { name: /The loop/ }).getByRole("listitem").nth(0).getByRole("link").getAttribute("href");
    expect(origin).not.toBe(before);
    await expect(cb).toHaveAttribute("href", /basescan\.org\/tx\/0x[0-9a-f]{64}/);
  }).toPass({ timeout: 10_000 });
  await expect(page.getByTestId("full-ms")).toContainText(/\d/);
  expect(Date.now() - t1).toBeLessThan(10_000);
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

test("target weight, drift band and shares are shown", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("policy-line")).toContainText(/set by the vault owner/);
  await expect(page.getByText(/target \d+\.\d\d% ± \d+\.\d\d%/).first()).toBeVisible();
  // Shares appear once /api/state has answered (it reads both chains; allow for slow public RPCs).
  await expect(page.getByText("Shares outstanding (kVS)")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/Anyone can deposit and withdraw/)).toBeVisible();
});

test("top status line and guest button agree with /api/state", async ({ page, request }) => {
  const statePromise = page.waitForResponse((r) => r.url().includes("/api/state") && r.ok(), { timeout: 15_000 });
  await page.goto("/");
  const s = await (await statePromise).json();
  await expect(page.getByText("loading the live loop…")).toHaveCount(0, { timeout: 5_000 });
  const line = page.getByTestId("status-line");
  if (s.recovery?.undelivered) {
    await expect(line).toBeVisible();
    // Above the fold on a phone.
    const box = await line.boundingBox();
    expect(box!.y + box!.height).toBeLessThanOrEqual(page.viewportSize()!.height);
    await expect(line).toContainText(s.recovery.outOfBand ? "vault out of band" : "vault in band via a later pool move");
  } else {
    await expect(line).toHaveCount(0);
  }
  if (s.guest && !s.guest.available) {
    await expect(page.getByRole("button", { name: /Guest button resting|Loop running/ })).toBeDisabled();
  }
});

test("no placeholder strings on the page, and every button is at least 44 px tall", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("loading the live loop…")).toHaveCount(0, { timeout: 15_000 });
  const text = await page.locator("body").innerText();
  expect(text).not.toMatch(/\[(REAL [^\]]*|TODO[^\]]*|PLACEHOLDER[^\]]*|live)\]/);
  const heights = await page.$$eval(".btn", (els) => els.map((e) => [e.textContent?.trim().slice(0, 40), e.getBoundingClientRect().height] as const));
  for (const [label, h] of heights) expect(h, `button "${label}"`).toBeGreaterThanOrEqual(44);
});

test("skip link is off screen until focused, visible when focused", async ({ page }) => {
  await page.goto("/");
  const skip = page.getByRole("link", { name: "Skip to the loop" });
  const offScreen = async () => {
    const b = await skip.boundingBox();
    return !b || b.y + b.height <= 0;
  };
  expect(await offScreen()).toBe(true);
  await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  const b = await skip.boundingBox();
  expect(b!.y).toBeGreaterThanOrEqual(0);
  expect(b!.y + b!.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  await page.keyboard.press("Tab");
  await expect(skip).not.toBeFocused();
  await expect.poll(offScreen).toBe(true);
});

test("break-it page: results load, every attack has a verdict, no sideways scroll", async ({ page }) => {
  const res = await page.goto("/break-it/");
  expect(res?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  await expect(page.getByRole("heading", { level: 1 })).not.toHaveText("Try to break Kairos."); // data loaded
  const rows = page.locator("ol > li").filter({ has: page.getByText(/^(Held|Attack worked|Differs from expected)$/) });
  await expect(rows.first()).toBeVisible();
  expect(await rows.count()).toBeGreaterThanOrEqual(5);
  await expect(page.getByRole("heading", { name: "Drift avoided" })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
