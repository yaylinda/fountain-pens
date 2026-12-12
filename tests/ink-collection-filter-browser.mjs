// Run against a local Vite server with synthetic public config and Playwright.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const browser = await chromium.launch({
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
});
const inks = [
  ["[Day 02] Little Helper", "Burgundy Edition 2026", "Diamine"],
  ["[Day 01] Irish Cream", "Burgundy Edition 2026", "Diamine"],
  ["[Day 01] Celestial Skies", "Teal Edition 2025", "Diamine"],
  ["[Day 03] Three French Hens", "Burgundy Edition 2026", "Diamine", true],
  ["Kon-Peki", "Iroshizuku", "Pilot"],
].map(([name, collection, brand, archived], index) => ({
  id: String(index), name, collection, brand, archived: Boolean(archived), favorite: false, colorHex: null,
  ...(index === 0 && {
    reference: {
      inkId: "0", name, productCode: null, properties: ["Pigment Shimmer"], glitterColors: [],
      inspiration: { author: null, work: null, series: "" },
    },
  }),
}));
const state = { inks, pens: [], events: [], asOf: "2026-12-11", canEdit: false };
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
await page.route("**/*", async (route) => {
  const url = new URL(route.request().url());
  if (["localhost", "127.0.0.1"].includes(url.hostname)) return route.continue();
  if (url.pathname.endsWith("/rpc/get_collection")) return route.fulfill({ json: state });
  return route.abort();
});
const picker = page.getByRole("combobox", { name: "Collection", exact: true });
const sort = page.getByRole("combobox", { name: "Sort by", exact: true });
const names = page.locator(".collection-row .object-name");
const expectNames = async (list) => assert.deepEqual(await names.allTextContents(), list);
try {
  await mkdir(".artifacts/ink-collection-filter", { recursive: true });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${process.env.DESK_URL || "http://127.0.0.1:5196/"}#inks`);
    await picker.waitFor();
    await page.getByRole("checkbox", { name: "Diamine", exact: true }).click();
    await picker.selectOption({ label: "Burgundy Edition 2026" });
    await expectNames(["[Day 01] Irish Cream", "[Day 02] Little Helper"]);
    assert.match(await page.locator(".ink-row-properties").innerText(), /Pigment Shimmer/);
    await sort.selectOption("name-desc");
    await expectNames(["[Day 02] Little Helper", "[Day 01] Irish Cream"]);
    const search = page.getByRole("searchbox");
    await search.fill("shimmer");
    await expectNames(["[Day 02] Little Helper"]);
    await search.clear();
    await sort.selectOption("collection");
    await page.getByRole("checkbox", { name: "Include archived" }).check();
    await expectNames(["[Day 01] Irish Cream", "[Day 02] Little Helper", "[Day 03] Three French Hens"]);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: `.artifacts/ink-collection-filter/inks-${width}.png` });
    await page.getByRole("checkbox", { name: "Pilot", exact: true }).click();
    assert.equal(await picker.inputValue(), "");
    await expectNames(["Kon-Peki"]);
    await page.getByRole("button", { name: "Clear filters", exact: true }).click();
    assert.equal(await sort.inputValue(), "collection");
    assert.equal(await names.count(), 4);
  }
  assert.deepEqual(errors, []);
  console.log("PASS ink collection and sort: day order, descending name, effect search, archives, brand, reset, desktop and mobile");
} finally {
  await browser.close();
}
