import { chromium } from "playwright-core";
import path from "path";
const OUT = "C:\\Users\\Sahil shaikh\\AppData\\Local\\Temp\\opencode";
const browser = await chromium.connectOverCDP("http://localhost:9222");
const page = browser.contexts().flatMap((c) => c.pages()).find((p) => !p.url().includes("overlay"));
const logs = [];
page.on("console", (m) => { if (m.type() === "error") logs.push(`console: ${m.text()}`); });
page.on("pageerror", (e) => logs.push(`pageerror: ${e.message}`));
await page.waitForTimeout(800);

const rail = async (label) => {
  await page.locator(`aside button[aria-label="${label}"]`).click();
  await page.waitForTimeout(600);
};
const theme = () => page.evaluate(() => document.documentElement.dataset.theme ?? "system");

await rail("Home");
const searchInput = page.locator('form input[type="search"]').first();
await searchInput.fill("build");
await page.waitForTimeout(1500);
const dropdownText = await searchInput.locator("xpath=ancestor::form").innerText();
console.log("DROPDOWN:", JSON.stringify(dropdownText));
const firstResult = searchInput.locator("xpath=ancestor::form").locator("button").first();
const resultCount = await searchInput.locator("xpath=ancestor::form").locator("button").count();
console.log("result buttons:", resultCount);
await page.screenshot({ path: path.join(OUT, "prod-search2.png") });
if (resultCount > 0) {
  await firstResult.click();
  await page.waitForTimeout(1200);
}
const h1 = await page.locator("h1").innerText();
const histInput = page.locator('main input[type="search"], input[type="search"]').last();
const body = await page.locator("body").innerText();
const histSearchValue = await page.locator('div.bento-card input[type="search"]').first().inputValue().catch(() => "n/a");
console.log("AFTER CLICK: h1=", h1, "historySearch=", JSON.stringify(histSearchValue), "hasEntry=", body.includes("what you have to build"));
await page.screenshot({ path: path.join(OUT, "prod-history-search2.png") });
// clear history search
await page.locator('div.bento-card input[type="search"]').first().fill("");
await page.waitForTimeout(500);

// theme -> dark
await rail("Home");
let guard = 0;
while ((await theme()) !== "dark" && guard++ < 4) {
  const b = page.locator("aside button").filter({ has: page.locator("svg.lucide-sun, svg.lucide-moon, svg.lucide-monitor") }).first();
  await b.click();
  await page.waitForTimeout(500);
}
console.log("THEME NOW:", await theme());
await page.screenshot({ path: path.join(OUT, "prod-home-dark.png") });
console.log("LOGS", JSON.stringify(logs));
await browser.close();
