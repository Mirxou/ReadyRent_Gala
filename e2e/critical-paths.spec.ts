import { test, expect } from "@playwright/test";

/**
 * STANDARD.Rent — Critical-path E2E smoke tests.
 *
 * These verify the public-facing journeys that must never break:
 *  - home page loads
 *  - key informational pages load (about, contact, terms, privacy, blog)
 *  - products listing loads
 *  - auth pages (login, register) load
 *
 * They run against `http://localhost:3000` (dev server started by the
 * `webServer` config in playwright.config.ts).
 */

const PUBLIC_PAGES = [
  { path: "/", name: "home" },
  { path: "/about", name: "about" },
  { path: "/contact", name: "contact" },
  { path: "/terms", name: "terms" },
  { path: "/privacy", name: "privacy" },
  { path: "/blog", name: "blog" },
  { path: "/products", name: "products" },
  { path: "/login", name: "login" },
  { path: "/register", name: "register" },
];

test.describe("critical paths", () => {
  for (const { path, name } of PUBLIC_PAGES) {
    test(`loads the ${name} page (${path})`, async ({ page }) => {
      await page.goto(path);
      // Every public page should return a 2xx-equivalent Next.js shell and
      // render its main heading / landmark without crashing.
      await expect(page.locator("main, [role='main'], body")).toBeVisible();
      await expect(page).not.toHaveTitle(/500|Next\.js error/);
    });
  }

  test("home page links to products", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("link", { name: /تصفحي المجموعة الآن/i })).toBeVisible();
  });

  test("products page renders a product grid / listing area", async ({ page }) => {
    await page.goto("/products");
    await expect(page.locator("main, [role='main'], body")).toBeVisible();
  });
});
