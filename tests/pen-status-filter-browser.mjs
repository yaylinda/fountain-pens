// Run against a local Vite server with synthetic public config and Playwright.
// All backend requests are intercepted; no production collection is accessed.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const browser = await chromium.launch({
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
});
const pens = [
  ["Queued", true, false],
  ["Clean", false, false],
  ["Both", true, false],
  ["Refilled", false, false],
  ["Unrecorded", false, false],
  ["Archived", false, true],
].map(([model, needsRefill, archived], i) => ({
  id: model, brand: i === 0 ? "Lamy" : i === 1 ? "Sailor" : i === 3 ? "TWSBI" : "Pilot", model,
  color: "Blue", nibSize: "Fine", nibType: "Steel", needsRefill, archived, favorite: false,
}));
const event = (penId, kind, sequence) => ({
  id: `event-${sequence}`, penId, kind, sequence: String(sequence),
  date: "2026-10-01", inkIds: kind === "cleaning" ? [] : [penId === "Queued" ? "lamy-ink" : "ink"], notes: "", notPure: false,
});
const state = {
  pens,
  inks: [
    { id: "ink", brand: "Pilot", name: "Blue", collection: "", colorHex: "#32589c", archived: false, favorite: false },
    { id: "lamy-ink", brand: "Diamine", name: "Golden Ivy", collection: "", colorHex: "#657539", archived: false, favorite: false },
  ],
  events: [event("Queued", "refill", 1), event("Clean", "cleaning", 2),
    event("Both", "cleaning", 3), event("Refilled", "cleaning", 4),
    event("Refilled", "refill", 5), event("Archived", "cleaning", 6)],
  asOf: "2026-11-07", canEdit: false, writingLogs: [], palettes: [],
};
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
await page.route("**/*", async (route) => {
  const url = new URL(route.request().url());
  if (["localhost", "127.0.0.1"].includes(url.hostname)) return route.continue();
  assert.ok(url.pathname.endsWith("/rpc/get_collection"), `Unexpected request: ${url.pathname}`);
  await route.fulfill({ json: state });
});
const toggle = page.getByRole("button", { name: "Needs refill or cleaned & empty", exact: true });
const clear = page.getByRole("button", { name: "Clear filters", exact: true }).first();
const rows = page.locator(".collection-row");
const expectPens = async (names) => {
  await page.waitForFunction((count) => document.querySelectorAll(".collection-row").length === count, names.length);
  const text = await rows.allTextContents();
  for (const name of names) assert.ok(text.some((row) => row.includes(name)), `${name} is shown`);
};
try {
  await mkdir(".artifacts/pen-status-filter", { recursive: true });
  await page.goto(process.env.DESK_URL || "http://127.0.0.1:5196/");
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
    await page.getByRole("link", { name: "Pens", exact: true }).click();
    await expectPens(["Queued", "Clean", "Both", "Refilled", "Unrecorded"]);
    await toggle.click();
    assert.equal(await toggle.getAttribute("aria-pressed"), "true");
    await expectPens(["Queued", "Clean", "Both"]);
    await page.screenshot({ path: `.artifacts/pen-status-filter/pens-${width}.png` });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.getByRole("checkbox", { name: "Include archived" }).click();
    await expectPens(["Queued", "Clean", "Both", "Archived"]);
    await page.getByRole("searchbox").fill("archived");
    await expectPens(["Archived"]);
    await page.getByRole("searchbox").fill("");
    await page.getByRole("checkbox", { name: "Sailor", exact: true }).click();
    await expectPens(["Clean"]);
    await clear.click();
    assert.equal(await toggle.getAttribute("aria-pressed"), "false");
    await expectPens(["Queued", "Clean", "Both", "Refilled", "Unrecorded"]);
    await toggle.click();
    await page.getByRole("button", { name: "Currently inked", exact: true }).click();
    await expectPens(["Queued"]);
    await clear.click();
    await page.getByRole("link", { name: "Inks", exact: true }).click();
    assert.equal(await toggle.count(), 0);
    await page.getByRole("link", { name: "My desk", exact: true }).click();
    await page.getByRole("link", { name: "2 inked pens" }).click();
    await expectPens(["Queued", "Refilled"]);
    assert.match(page.url(), /#pens\?status=inked$/);
    const inked = page.getByRole("button", { name: "Currently inked", exact: true });
    assert.equal(await inked.getAttribute("aria-pressed"), "true");
    const lamy = page.getByRole("checkbox", { name: "Lamy", exact: true });
    const twsbi = page.getByRole("checkbox", { name: "TWSBI", exact: true });
    assert.equal(await lamy.locator(".brand-count").textContent(), "1");
    assert.equal(await page.getByRole("checkbox", { name: "Sailor", exact: true }).count(), 0);
    await lamy.click();
    await expectPens(["Queued"]);
    assert.match(await rows.first().textContent(), /Diamine Golden Ivy/);
    await page.getByRole("searchbox").fill("golden ivy");
    await expectPens(["Queued"]);
    await page.getByRole("searchbox").clear();
    await twsbi.click();
    await expectPens(["Refilled"]);
    assert.match(await rows.first().textContent(), /Pilot Blue/);
    await page.screenshot({ path: `.artifacts/pen-status-filter/inked-${width}.png` });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.reload();
    await expectPens(["Queued", "Refilled"]);
    assert.equal(await inked.getAttribute("aria-pressed"), "true");
    await clear.click();
    await expectPens(["Queued", "Clean", "Both", "Refilled", "Unrecorded"]);
    assert.match(page.url(), /#pens$/);
  }
  assert.deepEqual(errors, []);
  console.log("PASS combined pen filter: union, latest status, archive/search/brand/in-use, clear, desktop/mobile, pens only");
} finally {
  await browser.close();
}
