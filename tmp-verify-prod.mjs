import { chromium } from "playwright-core";
import path from "path";

const OUT = "C:\\Users\\Sahil shaikh\\AppData\\Local\\Temp\\opencode";
const browser = await chromium.connectOverCDP("http://localhost:9222");
const pages = browser.contexts().flatMap((c) => c.pages());
console.log("PAGES", pages.map((p) => `${p.url()} (${p.title()})`).join(" | "));
const page = pages.find((p) => !p.url().includes("overlay"));
if (!page) throw new Error("Main page not found");
const logs = [];
page.on("console", (m) => { if (m.type() === "error") logs.push(`console: ${m.text()}`); });
page.on("pageerror", (e) => logs.push(`pageerror: ${e.message}`));
await page.waitForTimeout(1500);

const info = async (tag) => {
  const m = await page.evaluate(() => ({
    w: innerWidth, h: innerHeight,
    theme: document.documentElement.dataset.theme ?? "system",
    h1: document.querySelector("h1")?.textContent?.trim(),
    sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
    overflow: Array.from(document.querySelectorAll("*")).filter(e => e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflowX === "visible" && !e.closest("[data-model-scroll]")).slice(0, 5).map(e => `${e.tagName}.${(e.className || "").toString().slice(0, 40)} ${e.scrollWidth}>${e.clientWidth}`),
  }));
  console.log(tag, JSON.stringify(m));
};
const shot = async (name) => page.screenshot({ path: path.join(OUT, `${name}.png`) });
const rail = async (label) => {
  await page.locator(`aside button[aria-label="${label}"]`).click();
  await page.waitForTimeout(label === "AI Models" ? 3500 : 450);
};
const cycleTheme = async () => {
  const b = page.locator("aside button").filter({ has: page.locator("svg.lucide-sun, svg.lucide-moon, svg.lucide-monitor") }).first();
  const before = await page.evaluate(() => document.documentElement.dataset.theme);
  await b.click();
  await page.waitForTimeout(500);
  const after = await page.evaluate(() => document.documentElement.dataset.theme);
  return `${before}->${after}`;
};

await info("prod-home");
console.log("rail buttons:", await page.locator("aside button").count());
console.log("body has local engine:", (await page.locator("body").innerText()).includes("qwen2.5:1.5b"), "Ready:", (await page.locator("body").innerText()).includes("Ready"));

for (const [label, file] of [["History", "history"], ["AI Models", "models"], ["Formats", "formats"], ["Dictionary", "dictionary"], ["Shortcuts", "shortcuts"], ["Settings", "settings"]]) {
  await rail(label);
  await info(`prod-${file}`);
  if (["models", "formats", "settings", "history"].includes(file)) await shot(`prod-${file}`);
}

// Models page content
await rail("AI Models");
await page.waitForTimeout(2500);
const modelsText = await page.locator("body").innerText();
console.log("models: qwen=", modelsText.includes("qwen2.5:1.5b"), "active=", modelsText.includes("Active model"), "customDup=", (modelsText.match(/qwen2\.5:1\.5b/g) || []).length);
await shot("prod-models");
await page.getByRole("button", { name: "API providers" }).click();
await page.waitForTimeout(600);
const testBtn = page.getByRole("button", { name: /Test connection/i });
console.log("test btn disabled:", await testBtn.first().isDisabled());
await testBtn.first().click();
await page.waitForTimeout(6000);
const provText = await page.locator("body").innerText();
console.log("test result:", provText.split("\n").filter((l) => /Connection works|Connection failed/i.test(l)).join(" | "));

// Global search -> enter result -> history filtered
await page.locator('form input[type="search"]').first().fill("prompt");
await page.waitForTimeout(1000);
const hasDropdown = await page.locator(".bento-card.absolute, [class*='absolute'][class*='top-[calc']").count();
console.log("search dropdown visible:", hasDropdown > 0);
await shot("prod-search");
const result = page.locator('[class*="top-[calc"] button').first();
console.log("search results:", await page.locator('[class*="top-[calc"] button').count());
if (await result.count()) {
  await result.click();
  await page.waitForTimeout(1000);
} else {
  await rail("History");
  await page.locator('input[type="search"]').first().fill("prompt");
  await page.waitForTimeout(800);
}
const histText = await page.locator("body").innerText();
console.log("history after search: h1=", await page.locator("h1").innerText(), "filteredHasPrompt=", histText.includes("write a perfect prompt"));
const histSearchVal = await page.locator('input[type="search"]').first().inputValue();
console.log("history search value:", JSON.stringify(histSearchVal));

// Theme toggle persistence (system/current -> cycle twice, check data-theme changes)
await rail("Home");
const t1 = await cycleTheme();
const t2 = await cycleTheme();
console.log("theme cycles:", t1, t2, "final:", await page.evaluate(() => document.documentElement.dataset.theme));
await shot("prod-home-final");
await info("prod-final");

// Format pill switch
const emailPill = page.getByRole("button", { name: "Email", exact: true });
if (await emailPill.count()) { await emailPill.first().click(); await page.waitForTimeout(600); }
const aiPill = page.getByRole("button", { name: "AI Prompt", exact: true });
if (await aiPill.count()) { await aiPill.first().click(); await page.waitForTimeout(600); }
console.log("active format after restore:", await page.evaluate(() => document.body.innerText.includes("AI Prompt")));

console.log("LOGS", JSON.stringify(logs));
await browser.close();
