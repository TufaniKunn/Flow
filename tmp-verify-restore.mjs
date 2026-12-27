import { chromium } from "playwright-core";
import path from "path";

const OUT = "C:\\Users\\Sahil shaikh\\AppData\\Local\\Temp\\opencode";
const browser = await chromium.connectOverCDP("http://localhost:9222");
const pages = browser.contexts().flatMap((c) => c.pages());
const page = pages.find((p) => !p.url().includes("overlay"));
if (!page) throw new Error("main page not found");
const logs = [];
page.on("console", (m) => {
  if (m.type() === "error") logs.push(`console: ${m.text()}`);
});
page.on("pageerror", (e) => logs.push(`pageerror: ${e.message}`));

const wait = (ms) => page.waitForTimeout(ms);

const snap = () =>
  page.evaluate(() => {
    const rect = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        x: Math.round(r.x),
        y: Math.round(r.y),
        w: Math.round(r.width),
        h: Math.round(r.height),
      };
    };
    const scrollAreas = Array.from(document.querySelectorAll("*"))
      .filter((e) => {
        const s = getComputedStyle(e);
        return (
          (s.overflowY === "auto" || s.overflowY === "scroll") &&
          e.getBoundingClientRect().height > 20
        );
      })
      .map((e) => ({
        cls: (e.className || "").toString().slice(0, 60),
        rect: rect(e),
        sh: e.scrollHeight,
        ch: e.clientHeight,
      }));
    return {
      w: innerWidth,
      h: innerHeight,
      h1: document.querySelector("h1")?.textContent?.trim(),
      tabs: Array.from(document.querySelectorAll('[role="tab"]')).map((b) => ({
        text: b.textContent?.trim(),
        selected: b.getAttribute("aria-selected"),
      })),
      table: rect(document.querySelector('[role="radiogroup"]')),
      rows: Array.from(
        document.querySelectorAll('[role="radiogroup"] [data-row]'),
      ).map((r) => ({
        id: r.getAttribute("data-row"),
        checked: r.getAttribute("aria-checked"),
        text: r.textContent?.replace(/\s+/g, " ").trim().slice(0, 140),
      })),
      sections: Array.from(
        document.querySelectorAll('[role="radiogroup"] [data-section]'),
      ).map((s) => s.getAttribute("data-section")),
      sectionText: document
        .querySelector('[role="radiogroup"]')
        ?.textContent?.replace(/\s+/g, " ")
        .slice(0, 400),
      scrollAreas,
      sw: document.documentElement.scrollWidth,
      cw: document.documentElement.clientWidth,
    };
  });

console.log("INITIAL", JSON.stringify(await snap()));
await page.screenshot({ path: path.join(OUT, "restore-00-home.png") });

// Go to AI Models
await page.locator('aside button[aria-label="AI Models"]').click();
await wait(1200);
const models = await snap();
console.log("MODELS DEFAULT", JSON.stringify(models));
await page.screenshot({ path: path.join(OUT, "restore-01-models.png") });

// Inspect full row list in table and scroll container
const rowDetails = await page.evaluate(() => {
  const list = document.querySelector('[role="radiogroup"]');
  const names = Array.from(list?.querySelectorAll("[data-row]") ?? []).map(
    (r) => r.getAttribute("data-row"),
  );
  return {
    names,
    listScrollHeight: list?.scrollHeight,
    listClientHeight: list?.clientHeight,
    listRect: (() => {
      const r = list?.getBoundingClientRect();
      return r
        ? [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]
        : null;
    })(),
  };
});
console.log("ROW DETAILS", JSON.stringify(rowDetails));

// Search filter tests
const search = page.locator('[role="radiogroup"]').locator("xpath=previous::*[1]");
const tableInput = page
  .locator('[role="radiogroup"]')
  .locator("xpath=ancestor::div[contains(@class,'group/list')]")
  .locator('input[type="search"]')
  .first();
console.log("search input count", await tableInput.count());
await tableInput.fill("whisper");
await wait(400);
console.log(
  "SEARCH whisper",
  JSON.stringify({
    rows: await page.locator('[role="radiogroup"] [data-row]').count(),
    text: (await page.locator('[role="radiogroup"]').innerText()).replace(/\s+/g, " ").slice(0, 300),
  }),
);
await tableInput.fill("zzzznomatch");
await wait(300);
console.log(
  "SEARCH nomatch",
  JSON.stringify({
    rows: await page.locator('[role="radiogroup"] [data-row]').count(),
    text: (await page.locator('[role="radiogroup"]').innerText()).replace(/\s+/g, " ").slice(0, 200),
  }),
);
await tableInput.press("Escape");
await tableInput.press("Escape");
await wait(300);
console.log("after escape rows", await page.locator('[role="radiogroup"] [data-row]').count());

// Writing providers tab
await page.getByRole("tab", { name: "Writing providers" }).click();
await wait(500);
const writing = await page.evaluate(() => {
  const panel = document.querySelector('[role="tabpanel"]');
  const rect = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
  };
  const toggle = panel?.querySelector('button[role="switch"], input[type="checkbox"]');
  return {
    h1: document.querySelector("h1")?.textContent?.trim(),
    panelText: panel?.textContent?.replace(/\s+/g, " ").slice(0, 1200),
    panelRect: rect(panel),
    warning: panel?.textContent?.includes("AI model is not ready"),
    toggle: toggle
      ? { tag: toggle.tagName, role: toggle.getAttribute("role"), checked: toggle.getAttribute("aria-checked"), text: toggle.textContent?.trim() }
      : null,
    buttons: Array.from(panel?.querySelectorAll("button") ?? []).map((b) => ({
      text: b.textContent?.replace(/\s+/g, " ").trim(),
      disabled: b.disabled,
    })),
  };
});
console.log("WRITING TAB", JSON.stringify(writing));
await page.screenshot({ path: path.join(OUT, "restore-02-writing.png") });

// Provider select options
const providerBtn = page
  .locator('[role="tabpanel"] button')
  .filter({ hasText: /OpenAI|Select provider|Writing/ })
  .first();
const comboCount = await page.locator('[role="tabpanel"] [role="combobox"]').count();
console.log("combobox count", comboCount);
if (comboCount > 0) {
  await page.locator('[role="tabpanel"] [role="combobox"]').first().click();
  await wait(300);
  const options = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[role="option"]')).map((o) =>
      o.textContent?.replace(/\s+/g, " ").trim(),
    ),
  );
  console.log("PROVIDER OPTIONS", JSON.stringify(options));
  await page.screenshot({ path: path.join(OUT, "restore-03-providers.png") });
  await page.keyboard.press("Escape");
  await wait(200);
}

// Back to Models tab
await page.getByRole("tab", { name: "Models", exact: true }).click();
await wait(400);
const back = await snap();
console.log("BACK TO MODELS", JSON.stringify({ h1: back.h1, rows: back.rows.length, table: back.table, tabs: back.tabs }));

console.log("LOGS", JSON.stringify(logs));
await browser.close();
