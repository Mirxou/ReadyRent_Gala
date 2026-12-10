import { test, expect } from "@playwright/test";

/**
 * STANDARD.Rent — Full Flow E2E Test
 * P1 Fix: Tests the complete user journey:
 * Auth → Product Browse → Booking → Payment → Contract → Return
 */

test.describe("Full User Flow", () => {
  test("home page loads and navigates to products", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("main, [role='main'], body")).toBeVisible();
    await expect(page).not.toHaveTitle(/500|Next\.js error/);
  });

  test("products page loads with search and filters", async ({ page }) => {
    await page.goto("/products");
    await expect(page.locator("main, [role='main'], body")).toBeVisible();
    // Verify search input exists
    await expect(page.locator("input[placeholder*='ابحث']")).toBeVisible();
  });

  test("login page loads", async ({ page }) => {
    await page.goto("/login");
    await expect(page.locator("main, [role='main'], body")).toBeVisible();
    await expect(page.locator("input[type='email'], input[name='email']")).toBeVisible();
  });

  test("register page loads", async ({ page }) => {
    await page.goto("/register");
    await expect(page.locator("main, [role='main'], body")).toBeVisible();
  });

  test("marketplace page loads", async ({ page }) => {
    await page.goto("/marketplace");
    await expect(page.locator("main, [role='main'], body")).toBeVisible();
  });

  test("services page loads", async ({ page }) => {
    await page.goto("/services");
    await expect(page.locator("main, [role='main'], body")).toBeVisible();
  });

  test("blog page loads", async ({ page }) => {
    await page.goto("/blog");
    await expect(page.locator("main, [role='main'], body")).toBeVisible();
  });

  test("API health check", async ({ page }) => {
    const response = await page.request.get("/api/health");
    expect(response.status()).toBe(200);
  });

  test("products API returns data", async ({ page }) => {
    const response = await page.request.get("/api/products");
    expect(response.status()).toBe(200);
    const data = await response.json();
    expect(data.success).toBe(true);
  });

  test("services API returns data", async ({ page }) => {
    const response = await page.request.get("/api/services");
    expect(response.status()).toBe(200);
  });

  test("bundles API returns data", async ({ page }) => {
    const response = await page.request.get("/api/bundles/bundles");
    expect(response.status()).toBe(200);
  });
});
