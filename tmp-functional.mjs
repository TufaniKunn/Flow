import { chromium } from "playwright-core";

const browser = await chromium.connectOverCDP("http://localhost:9222");
const pages = browser.contexts().flatMap((c) => c.pages());
const page = pages.find((p) => !p.url().includes("overlay"));
if (!page) throw new Error("Main page not found");
const wait = (ms) => page.waitForTimeout(ms);
const logs = [];
page.on("console", (m) => {
  if (m.type() === "error" || m.type() === "warning")
    logs.push(`${m.type()}: ${m.text()}`);
});
page.on("pageerror", (e) => logs.push(`pageerror: ${e.message}`));

const out = {};
out.initial = await page.evaluate(() => ({
  url: location.href,
  dataset: document.documentElement.dataset.theme ?? null,
  inner: [window.innerWidth, window.innerHeight],
  outer: [window.outerWidth, window.outerHeight],
  screen: [screen.width, screen.height],
  avail: [screen.availWidth, screen.availHeight],
  dpr: devicePixelRatio,
  titleButtons: Array.from(document.querySelectorAll("header button")).map(
    (b) => b.getAttribute("aria-label"),
  ),
  activeNav: document
    .querySelector('aside button[aria-current="page"]')
    ?.getAttribute("aria-label"),
}));

// --- maximize / restore ---
const titleBtn = page
  .locator("header > div:last-child > button")
  .nth(1);
if ((await titleBtn.count()) === 1) {
  const label = async () =>
    (await titleBtn.getAttribute("aria-label")) ?? null;
  const snap = async () => ({
    label: await label(),
    inner: await page.evaluate(() => [
      window.innerWidth,
      window.innerHeight,
    ]),
    outer: await page.evaluate(() => [
      window.outerWidth,
      window.outerHeight,
    ]),
  });
  const cycles = [];
  for (let i = 0; i < 4; i++) {
    const before = await snap();
    cycles.push({ before });
    if (cycles.length === 1) {
      // If not already maximized, maximize first; otherwise leave maximize state.
      if (before.label !== "Restore") {
        await titleBtn.click();
        await wait(900);
        cycles[0].afterFirst = await snap();
      }
    } else break;
  }
  // Now ensure we exercise unmaximize -> maximize once from any starting state.
  let current = await snap();
  if (current.label === "Restore") {
    await titleBtn.click();
    await wait(900);
    const restored = await snap();
    await titleBtn.click();
    await wait(900);
    const remax = await snap();
    out.window = { start: current, restored, remax };
  } else {
    await titleBtn.click();
    await wait(900);
    const maxed = await snap();
    await titleBtn.click();
    await wait(900);
    const restored = await snap();
    await titleBtn.click();
    await wait(900);
    const remax = await snap();
    out.window = { start: current, maxed, restored, remax };
  }
} else {
  out.window = { error: "titlebar maximize button not found" };
}

// --- theme cycle ---
await page.locator('aside nav button[aria-label="Home"]').click().catch(() => {});
await wait(500);
const themeBtn = page.locator('aside button[aria-label^="Theme:"]');
out.themeCycle = [];
out.themeCycle.push(
  await page.evaluate(() => ({
    label: document.querySelector('aside button[aria-label^="Theme:"]')?.getAttribute("aria-label"),
    dataset: document.documentElement.dataset.theme ?? null,
    canvasBg: getComputedStyle(document.querySelector(".bento-canvas")).backgroundColor,
    canvasImage: getComputedStyle(document.querySelector(".bento-canvas")).backgroundImage.slice(0, 80),
  })),
);
for (let i = 0; i < 3; i++) {
  await themeBtn.click();
  await wait(900);
  out.themeCycle.push(
    await page.evaluate(() => ({
      label: document.querySelector('aside button[aria-label^="Theme:"]')?.getAttribute("aria-label"),
      dataset: document.documentElement.dataset.theme ?? null,
      canvasBg: getComputedStyle(document.querySelector(".bento-canvas")).backgroundColor,
      canvasImage: getComputedStyle(document.querySelector(".bento-canvas")).backgroundImage.slice(0, 80),
    })),
  );
}

// --- accent swatches ---
await page.locator('aside nav button[aria-label="Settings"]').click();
await wait(600);
const tabClicked = await page.evaluate(() => {
  const btn = Array.from(
    document.querySelectorAll(".bento-canvas .bento-card.inline-flex > button"),
  ).find((b) => b.textContent.trim() === "Appearance");
  if (btn) btn.click();
  return !!btn;
});
await wait(400);
const accentState = () =>
  page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    const logo = document.querySelector("aside .shadow-logo");
    return {
      flowDark: document.documentElement.style.getPropertyValue("--flow-accent-dark"),
      flowLight: document.documentElement.style.getPropertyValue("--flow-accent-light"),
      logoPrimary: root.getPropertyValue("--color-logo-primary").trim(),
      iconBg: root.getPropertyValue("--icon-active-bg").trim(),
      logoBg: logo ? getComputedStyle(logo).backgroundImage : null,
      selected: document
        .querySelector(".accent-swatch.border-text")
        ?.getAttribute("aria-label"),
      stored: localStorage.getItem("flow.accent"),
    };
  });
out.accent = { tabClicked, initial: await accentState() };
await page.locator('.accent-swatch[aria-label="Violet"]').click();
await wait(900);
out.accent.violet = await accentState();
await page.locator('.accent-swatch[aria-label="Blue"]').click();
await wait(900);
out.accent.restored = await accentState();

// --- writing provider dropdown ---
await page.locator('aside nav button[aria-label="AI Models"]').click();
await wait(1600);
const writingTab = page.locator("#ai-models-tab-writing");
if ((await writingTab.count()) > 0) {
  await writingTab.click();
  await wait(700);
}
out.provider = await page.evaluate(() => {
  const btns = Array.from(
    document.querySelectorAll(".bento-canvas button[aria-expanded]"),
  );
  return btns.map((b) => ({
    text: b.textContent.trim().slice(0, 60),
    expanded: b.getAttribute("aria-expanded"),
  }));
});
const providerBtn = page
  .locator(".bento-canvas button[aria-expanded]")
  .filter({ hasText: /^OpenAI/ })
  .first();
if ((await providerBtn.count()) > 0) {
  await providerBtn.click();
  await wait(450);
  out.providerOpen = await page.evaluate(() => {
    const btn = Array.from(
      document.querySelectorAll(".bento-canvas button[aria-expanded]"),
    ).find((b) => b.getAttribute("aria-expanded") === "true");
    if (!btn) return null;
    const wrapper = btn.parentElement;
    const menu = wrapper?.querySelector(":scope > div.bento-card");
    const mcs = menu ? getComputedStyle(menu) : null;
    return {
      expanded: btn.getAttribute("aria-expanded"),
      menuBg: mcs?.backgroundColor ?? null,
      menuBorder: mcs?.borderTopColor ?? null,
      menuShadow: mcs?.boxShadow ?? null,
      options: menu
        ? Array.from(menu.querySelectorAll("button")).map((b) => b.textContent.trim())
        : [],
    };
  });
  await page.keyboard.press("Escape");
  await wait(400);
  out.providerAfterEsc = await page.locator(".bento-canvas button[aria-expanded]").first().getAttribute("aria-expanded");
}

// --- clear top search and return Home ---
await page.locator('aside nav button[aria-label="Home"]').click();
await wait(550);
const search = page.locator('.bento-canvas form input[type="search"]').first();
if ((await search.count()) > 0) {
  await search.fill("");
  await page.keyboard.press("Escape");
  await wait(350);
  out.searchCleared = await search.inputValue();
}
out.final = await page.evaluate(() => ({
  dataset: document.documentElement.dataset.theme ?? null,
  activeNav: document
    .querySelector('aside button[aria-current="page"]')
    ?.getAttribute("aria-label"),
  inner: [window.innerWidth, window.innerHeight],
  titleButtons: Array.from(document.querySelectorAll("header button")).map(
    (b) => b.getAttribute("aria-label"),
  ),
}));
out.logs = logs;
console.log(JSON.stringify(out, null, 2));
await browser.close();
