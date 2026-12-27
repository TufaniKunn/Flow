import { chromium } from "playwright-core";
import fs from "fs";
import path from "path";

const OUT =
  "C:\\Users\\Sahil shaikh\\AppData\\Local\\Temp\\opencode\\after-polish";
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.connectOverCDP("http://localhost:9222");
const pages = browser.contexts().flatMap((c) => c.pages());
const page = pages.find((p) => !p.url().includes("overlay"));
if (!page) throw new Error("Main page not found");

const logs = [];
page.on("console", (m) => {
  if (m.type() === "error" || m.type() === "warning")
    logs.push(`${m.type()}: ${m.text()}`);
});
page.on("pageerror", (e) => logs.push(`pageerror: ${e.message}`));

const wait = (ms) => page.waitForTimeout(ms);
const snap = async (name) => {
  await wait(280);
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
};
const themeNow = () =>
  page.evaluate(() => document.documentElement.dataset.theme ?? "system");
const setThemeTo = async (target) => {
  for (let i = 0; i < 6; i++) {
    if ((await themeNow()) === target) return;
    await page.locator('aside button[aria-label^="Theme:"]').click();
    await wait(450);
  }
  throw new Error(`Could not switch theme to ${target}`);
};
const nav = async (label) => {
  await page.locator(`aside nav button[aria-label="${label}"]`).click();
  await wait(label === "AI Models" ? 1400 : 650);
};
const cssOf = (sel, props) =>
  page.evaluate(
    ({ sel, props }) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const out = {
        rect: [
          Math.round(r.x),
          Math.round(r.y),
          Math.round(r.width),
          Math.round(r.height),
        ],
      };
      for (const p of props) out[p] = cs[p];
      return out;
    },
    { sel, props },
  );

const checkLayout = async (name) =>
  page.evaluate((name) => {
    const scroller = Array.from(document.querySelectorAll("div")).find(
      (el) =>
        typeof el.className === "string" &&
        el.className.includes("flex-1") &&
        el.className.includes("overflow-y-auto") &&
        !el.closest("aside"),
    );
    const iw = window.innerWidth;
    const ih = window.innerHeight;
    const beyond = [];
    const els = document.querySelectorAll(
      ".bento-card, .bento-card-soft, .bento-hero, h1, .app-select__control",
    );
    for (const el of els) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.right > iw + 1 || r.left < -1 || r.bottom > ih + 1000) {
        beyond.push({
          tag: el.tagName,
          cls: String(el.className).slice(0, 60),
          left: Math.round(r.left),
          right: Math.round(r.right),
          bottom: Math.round(r.bottom),
        });
      }
    }
    return {
      name,
      inner: [iw, ih],
      doc: [
        document.documentElement.scrollWidth,
        document.documentElement.clientWidth,
        document.documentElement.scrollHeight,
      ],
      scroller: scroller
        ? {
            sw: scroller.scrollWidth,
            cw: scroller.clientWidth,
            sh: scroller.scrollHeight,
            ch: scroller.clientHeight,
          }
        : null,
      beyond: beyond.slice(0, 8),
      h1: document.querySelector("h1")?.textContent?.trim() ?? null,
    };
  }, name);

const commonMetrics = async (theme) =>
  page.evaluate((theme) => {
    const root = getComputedStyle(document.documentElement);
    const varNames = [
      "--color-text",
      "--color-background",
      "--color-logo-primary",
      "--color-primary-fg",
      "--color-ink-2",
      "--color-ink-3",
      "--color-line",
      "--color-line-strong",
      "--color-wash",
      "--color-pill-active",
      "--color-pill-active-fg",
      "--color-pill-idle",
      "--color-pill-soft",
      "--color-pill-idle-fg",
      "--color-pill-hover",
      "--color-pill-hover-fg",
      "--color-chip-active",
      "--color-chip-active-fg",
      "--color-chip-idle-bg",
      "--color-tag-bg",
      "--color-field",
      "--color-field-active",
      "--color-menu-bg",
      "--color-tooltip",
      "--color-tooltip-fg",
      "--color-icon-tile",
      "--color-inset",
      "--bento-card",
      "--bento-card-soft",
      "--bento-border",
      "--bento-border-strong",
      "--bento-shadow",
      "--bento-shadow-soft",
      "--bento-hero",
      "--bento-hero-border",
      "--bento-canvas",
      "--bento-rail",
      "--bento-glass",
      "--select-menu-shadow",
      "--logo-mark-shadow",
      "--focus-ring",
      "--focus-ring-soft",
    ];
    const vars = {};
    for (const n of varNames) vars[n] = root.getPropertyValue(n).trim();

    const canvasEl = document.querySelector(".bento-canvas");
    const ccs = canvasEl ? getComputedStyle(canvasEl) : null;
    const asideEl = document.querySelector("aside");
    const acs = asideEl ? getComputedStyle(asideEl) : null;
    const active = document.querySelector('aside button[aria-current="page"]');
    const activeCs = active ? getComputedStyle(active) : null;
    const activeRect = active?.getBoundingClientRect();

    const asideRect = asideEl.getBoundingClientRect();
    const logoEl = asideEl.querySelector(".shadow-logo");
    const logoRect = logoEl.getBoundingClientRect();
    const iconEl = asideEl.querySelector("nav button svg");
    const iconRect = iconEl.getBoundingClientRect();
    const navBtns = Array.from(asideEl.querySelectorAll("nav button")).map(
      (b) => {
        const r = b.getBoundingClientRect();
        return {
          centerX: Math.round(r.x + r.width / 2),
          size: [Math.round(r.width), Math.round(r.height)],
        };
      },
    );
    const utilBtns = Array.from(
      asideEl.querySelectorAll(":scope > div:last-child button"),
    ).map((b) => {
      const r = b.getBoundingClientRect();
      return {
        label: b.getAttribute("aria-label"),
        centerX: Math.round(r.x + r.width / 2),
        size: [Math.round(r.width), Math.round(r.height)],
      };
    });
    const inactive = asideEl.querySelector(
      'nav button:not([aria-current="page"])',
    );
    const inactiveCs = inactive ? getComputedStyle(inactive) : null;

    const cards = [];
    for (const el of document.querySelectorAll(".bento-card, .bento-card-soft")) {
      if (el.closest("aside")) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const cs = getComputedStyle(el);
      const key = [
        cs.backgroundColor,
        cs.borderTopColor,
        cs.borderTopWidth,
        cs.borderRadius,
        cs.boxShadow,
      ].join(" | ");
      if (!cards.some((c) => c.key === key))
        cards.push({
          key,
          cls: String(el.className).slice(0, 70),
          bg: cs.backgroundColor,
          border: cs.borderTopColor,
          borderW: cs.borderTopWidth,
          radius: cs.borderRadius,
          shadow: cs.boxShadow,
        });
    }
    const heroEl = document.querySelector(".bento-hero");
    const heroCs = heroEl ? getComputedStyle(heroEl) : null;
    const h1 = document.querySelector("h1");
    const h1Cs = h1 ? getComputedStyle(h1) : null;
    const sub = h1?.parentElement?.querySelector("p");
    const subCs = sub ? getComputedStyle(sub) : null;
    const muted = document.querySelector(".text-ink-3");
    const mutedCs = muted ? getComputedStyle(muted) : null;

    const activePill = document.querySelector(
      '.bento-canvas [role="group"] button[aria-pressed="true"]',
    );
    const idlePill = document.querySelector(
      '.bento-canvas [role="group"] button[aria-pressed="false"]',
    );
    const pillInfo = (el) => {
      if (!el) return null;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return {
        text: el.textContent.trim(),
        rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
        bg: cs.backgroundColor,
        color: cs.color,
        border: cs.borderTopColor,
        shadow: cs.boxShadow,
      };
    };

    return {
      theme,
      dataTheme: document.documentElement.dataset.theme ?? null,
      vars,
      canvas: canvasEl
        ? {
            bg: ccs.backgroundColor,
            image: ccs.backgroundImage,
            borderRight: ccs.borderRightWidth,
            rect: ((r) => [
              Math.round(r.x),
              Math.round(r.y),
              Math.round(r.width),
              Math.round(r.height),
            ])(canvasEl.getBoundingClientRect()),
          }
        : null,
      aside: asideEl
        ? {
            rect: ((r) => [
              Math.round(r.x),
              Math.round(r.y),
              Math.round(r.width),
              Math.round(r.height),
            ])(asideRect),
            bg: acs.backgroundColor,
            borderRight: acs.borderRightWidth,
            borderTop: acs.borderTopWidth,
            borderBottom: acs.borderBottomWidth,
            backdrop: acs.backdropFilter,
          }
        : null,
      activeNav: active
        ? {
            label: active.getAttribute("aria-label"),
            rect: [
              Math.round(activeRect.x),
              Math.round(activeRect.y),
              Math.round(activeRect.width),
              Math.round(activeRect.height),
            ],
            cssSize: [activeCs.width, activeCs.height],
            bg: activeCs.backgroundColor,
            color: activeCs.color,
            shadow: activeCs.boxShadow,
            border: activeCs.borderTopWidth,
            radius: activeCs.borderRadius,
          }
        : null,
      inactiveNav: inactiveCs
        ? {
            label: inactive.getAttribute("aria-label"),
            color: inactiveCs.color,
            bg: inactiveCs.backgroundColor,
          }
        : null,
      navGeometry: {
        asideCenterX: Math.round(asideRect.x + asideRect.width / 2),
        logoCenterX: Math.round(logoRect.x + logoRect.width / 2),
        logoSize: [Math.round(logoRect.width), Math.round(logoRect.height)],
        logoIconSize: (() => {
          const svg = logoEl.querySelector("svg");
          const r = svg.getBoundingClientRect();
          return [Math.round(r.width), Math.round(r.height)];
        })(),
        logoShadow: getComputedStyle(logoEl).boxShadow,
        logoBackground: getComputedStyle(logoEl).backgroundImage,
        navBtns,
        utilBtns,
        iconSize: [Math.round(iconRect.width), Math.round(iconRect.height)],
      },
      cards,
      hero: heroEl
        ? {
            image: heroCs.backgroundImage,
            bg: heroCs.backgroundColor,
            border: heroCs.borderTopColor,
            borderW: heroCs.borderTopWidth,
            shadow: heroCs.boxShadow,
            color: heroCs.color,
          }
        : null,
      text: {
        h1: h1Cs?.color ?? null,
        sub: subCs?.color ?? null,
        muted: mutedCs?.color ?? null,
        logoBreadcrumb: document.querySelector("h1")
          ? null
          : null,
      },
      activePill: pillInfo(activePill),
      idlePill: pillInfo(idlePill),
    };
  }, theme);

const settings = { dark: {}, light: {}, overflow: [], logs };
const tabReport = {};
const clickSettingsTab = async (text) => {
  const buttons = page.locator(
    ".bento-canvas .bento-card.inline-flex > button",
  );
  const n = await buttons.count();
  for (let i = 0; i < n; i++) {
    if ((await buttons.nth(i).innerText()).trim() === text) {
      await buttons.nth(i).click();
      await wait(480);
      return true;
    }
  }
  return false;
};
const scrollInfo = () =>
  page.evaluate(() => {
    const scroller = Array.from(document.querySelectorAll("div")).find(
      (el) =>
        typeof el.className === "string" &&
        el.className.includes("flex-1") &&
        el.className.includes("overflow-y-auto") &&
        !el.closest("aside"),
    );
    if (!scroller) return null;
    return {
      scrollHeight: scroller.scrollHeight,
      clientHeight: scroller.clientHeight,
      scrollTop: scroller.scrollTop,
    };
  });
const scrollTo = (top) =>
  page.evaluate((top) => {
    const scroller = Array.from(document.querySelectorAll("div")).find(
      (el) =>
        typeof el.className === "string" &&
        el.className.includes("flex-1") &&
        el.className.includes("overflow-y-auto") &&
        !el.closest("aside"),
    );
    if (scroller) scroller.scrollTop = top;
    return scroller?.scrollTop ?? 0;
  }, top);

const captureSettings = async (themePrefix, themeKey) => {
  await nav("Settings");
  tabReport[themeKey] = {};
  const tabs = [
    ["Appearance", "appearance"],
    ["Audio", "audio"],
    ["AI", "ai"],
    ["Privacy", "privacy"],
    ["Performance", "performance"],
    ["Advanced", "advanced"],
    ["About", "about"],
  ];
  for (const [label, slug] of tabs) {
    const ok = await clickSettingsTab(label);
    await wait(200);
    const file = `${themePrefix}-settings-${slug}`;
    await snap(file);
    const layout = await checkLayout(`${themePrefix}-settings-${slug}`);
    if (
      layout.doc[0] > layout.doc[1] + 1 ||
      (layout.scroller && layout.scroller.sw > layout.scroller.cw + 1) ||
      layout.beyond.length
    )
      settings.overflow.push(layout);
    const si = await scrollInfo();
    let bottomShot = false;
    if (si && si.scrollHeight > si.clientHeight + 24) {
      await scrollTo(si.scrollHeight);
      await wait(200);
      await snap(`${file}-bottom`);
      await scrollTo(0);
      await wait(150);
      bottomShot = true;
    }
    tabReport[themeKey][label] = {
      clicked: ok,
      h1: layout.h1,
      bottomShot,
      scroll: si,
    };
    if (label === "Appearance") {
      settings[themeKey].swatches = await page.evaluate(() =>
        Array.from(document.querySelectorAll(".accent-swatch")).map((el) => {
          const cs = getComputedStyle(el);
          const check = el.querySelector("svg");
          return {
            label: el.getAttribute("aria-label"),
            bg: cs.backgroundColor,
            check: check ? getComputedStyle(check).color : null,
          };
        }),
      );
      settings[themeKey].settingsTabs = await page.evaluate(() =>
        Array.from(
          document.querySelectorAll(
            ".bento-canvas .bento-card.inline-flex > button",
          ),
        ).map((b) => ({
          text: b.textContent.trim(),
          bg: getComputedStyle(b).backgroundColor,
          color: getComputedStyle(b).color,
          shadow: getComputedStyle(b).boxShadow,
        })),
      );
    }
  }
};

const captureDialog = async (name) => {
  const btn = page.locator(".bento-canvas button").filter({
    hasText: /^New format$/,
  });
  if ((await btn.count()) === 0) return null;
  await btn.first().click();
  await wait(500);
  await snap(name);
  const info = await page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog) return null;
    const cs = getComputedStyle(dialog);
    const backdrop = dialog.parentElement;
    const bcs = backdrop ? getComputedStyle(backdrop) : null;
    const input = dialog.querySelector("input");
    const ics = input ? getComputedStyle(input) : null;
    const primary = Array.from(dialog.querySelectorAll("button")).find(
      (b) => getComputedStyle(b).backgroundColor !== "rgba(0, 0, 0, 0)",
    );
    const pcs = primary ? getComputedStyle(primary) : null;
    return {
      backdropBg: bcs?.backgroundColor ?? null,
      backdropFilter: bcs?.backdropFilter ?? null,
      bg: cs.backgroundColor,
      border: cs.borderTopColor,
      borderW: cs.borderTopWidth,
      radius: cs.borderRadius,
      shadow: cs.boxShadow,
      inputBg: ics?.backgroundColor ?? null,
      inputBorder: ics?.borderTopColor ?? null,
      primaryBg: pcs?.backgroundColor ?? null,
      primaryColor: pcs?.color ?? null,
    };
  });
  await page.keyboard.press("Escape");
  await wait(350);
  if ((await page.locator('[role="dialog"]').count()) > 0) {
    const close = page.locator('[role="dialog"] button[aria-label]').last();
    if (await close.count()) {
      await close.click();
      await wait(300);
    }
  }
  return info;
};

const clickTabByText = async (text) => {
  const tab = page
    .locator('.bento-canvas button[role="tab"]')
    .filter({ hasText: text })
    .first();
  if ((await tab.count()) === 0) return false;
  await tab.click();
  await wait(500);
  return true;
};

const captureModels = async (prefix, themeKey) => {
  await nav("AI Models");
  await wait(550);
  await snap(`${prefix}-ai-models`);
  const speechTab = page.locator("#ai-models-tab-speech");
  if (await speechTab.count()) {
    if ((await speechTab.getAttribute("aria-selected")) !== "true") {
      await speechTab.click();
      await wait(500);
    }
  }
  const modelsLayout = await checkLayout(`${prefix}-ai-models`);
  const info = await page.evaluate(() => ({
    h1s: Array.from(document.querySelectorAll("h1")).map((e) =>
      e.textContent.trim(),
    ),
    rows: document.querySelectorAll(
      "[data-model-scroll] [role='radio'], [data-model-scroll] [role='option']",
    ).length,
    radios: document.querySelectorAll("[role='radio']").length,
    tabs: Array.from(document.querySelectorAll("button[role='tab']")).map(
      (b) => ({
        id: b.id,
        text: b.textContent.trim(),
        selected: b.getAttribute("aria-selected"),
        bg: getComputedStyle(b).backgroundColor,
        color: getComputedStyle(b).color,
      }),
    ),
    search: !!document.querySelector(
      ".bento-canvas input[type='search']:not(form input)",
    ),
  }));
  settings[themeKey].models = { layout: modelsLayout, ...info };
  await clickTabByText(/Writing|Providers/i);
  await snap(`${prefix}-ai-models-writing`);
  settings[themeKey].writingSelect = await cssOf(".app-select__control", [
    "backgroundColor",
    "borderTopColor",
    "color",
    "boxShadow",
  ]);
  const control = page.locator(".app-select__control").first();
  if (await control.count()) {
    await control.click();
    await wait(400);
    await snap(`${prefix}-ai-models-writing-open`);
    settings[themeKey].writingMenu = await cssOf(".app-select__menu", [
      "backgroundColor",
      "borderTopColor",
      "boxShadow",
    ]);
    settings[themeKey].writingOption = await page.evaluate(() => {
      const el = document.querySelector(".app-select__option");
      if (!el) return null;
      const cs = getComputedStyle(el);
      return { bg: cs.backgroundColor, color: cs.color };
    });
    await page.keyboard.press("Escape");
    await wait(300);
  }
};

// -------------------- DARK --------------------
await setThemeTo("dark");
await nav("Home");
await snap("dark-home");
const dark = (settings.dark = await commonMetrics("dark"));
dark.layout = await checkLayout("dark-home");

const inactive = page.locator('aside nav button:not([aria-current="page"])').first();
dark.inactiveRest = await inactive.evaluate((el) => {
  const cs = getComputedStyle(el);
  return { color: cs.color, bg: cs.backgroundColor };
});
await inactive.hover();
await wait(300);
dark.inactiveHover = await inactive.evaluate((el) => {
  const cs = getComputedStyle(el);
  return { color: cs.color, bg: cs.backgroundColor };
});
dark.tooltip = await page.evaluate(() => {
  const el = document.querySelector('[role="tooltip"]');
  if (!el) return null;
  const cs = getComputedStyle(el);
  return {
    bg: cs.backgroundColor,
    color: cs.color,
    shadow: cs.boxShadow,
    text: el.textContent.trim(),
  };
});
await page.mouse.move(900, 500);
await wait(300);

const search = page.locator('.bento-canvas form input[type="search"]').first();
dark.searchRest = await search.evaluate((el) => {
  const cs = getComputedStyle(el);
  return { bg: cs.backgroundColor, border: cs.borderTopColor, shadow: cs.boxShadow };
});
await search.focus();
await wait(250);
dark.searchFocus = await search.evaluate((el) => {
  const cs = getComputedStyle(el);
  return { bg: cs.backgroundColor, border: cs.borderTopColor, shadow: cs.boxShadow };
});
await search.fill("What");
await wait(1400);
await snap("dark-search");
dark.searchResults = await page.evaluate(() => {
  const form = document.querySelector('.bento-canvas form');
  const panel = form?.querySelector(":scope > .bento-card");
  const btns = panel ? panel.querySelectorAll("button") : [];
  return {
    buttons: btns.length,
    panelBg: panel ? getComputedStyle(panel).backgroundColor : null,
    panelBorder: panel ? getComputedStyle(panel).borderTopColor : null,
    panelShadow: panel ? getComputedStyle(panel).boxShadow : null,
    firstText: btns[0]?.textContent?.trim().slice(0, 80) ?? null,
  };
});
const resultBtn = page.locator(".bento-canvas form > .bento-card button").first();
if (await resultBtn.count()) {
  await resultBtn.click();
  await wait(1000);
  dark.searchHandoff = await page.evaluate(() => ({
    activeNav: document
      .querySelector('aside button[aria-current="page"]')
      ?.getAttribute("aria-label"),
    h1: document.querySelector("h1")?.textContent?.trim(),
    historySearch:
      document.querySelector('.bento-canvas input[type="search"]')?.value ?? null,
  }));
  await snap("dark-history-search");
} else {
  dark.searchHandoff = null;
}
await nav("Home");

for (const [label, file] of [
  ["Formats", "formats"],
  ["Dictionary", "dictionary"],
  ["Shortcuts", "shortcuts"],
  ["History", "history"],
]) {
  await nav(label);
  await snap(`dark-${file}`);
  const layout = await checkLayout(`dark-${file}`);
  if (
    layout.doc[0] > layout.doc[1] + 1 ||
    (layout.scroller && layout.scroller.sw > layout.scroller.cw + 1) ||
    layout.beyond.length
  )
    settings.overflow.push(layout);
  if (label === "Formats") {
    dark.formats = await page.evaluate(() => {
      const badge = document.querySelector(".bg-chip-active");
      const activeTile = document.querySelector(".bg-pill-active");
      const activeCard = Array.from(
        document.querySelectorAll(".bento-canvas div"),
      ).find((el) => el.className.includes("border-option-line"));
      const cs = (el) => {
        if (!el) return null;
        const s = getComputedStyle(el);
        return {
          bg: s.backgroundColor,
          color: s.color,
          border: s.borderTopColor,
          shadow: s.boxShadow,
        };
      };
      return {
        badge: cs(badge),
        activeTile: cs(activeTile),
        activeCard: cs(activeCard),
        primaryBtn: (() => {
          const b = Array.from(document.querySelectorAll(".bento-canvas button")).find(
            (x) => x.textContent.trim() === "New format",
          );
          return cs(b);
        })(),
      };
    });
    dark.dialog = await captureDialog("dark-format-dialog");
  }
}

await captureSettings("dark", "dark");
await captureModels("dark", "dark");

// -------------------- LIGHT --------------------
await setThemeTo("light");
await nav("Home");
await snap("light-home");
const light = (settings.light = await commonMetrics("light"));
light.layout = await checkLayout("light-home");
const lightInactive = page
  .locator('aside nav button:not([aria-current="page"])')
  .first();
light.inactiveRest = await lightInactive.evaluate((el) => {
  const cs = getComputedStyle(el);
  return { color: cs.color, bg: cs.backgroundColor };
});
await lightInactive.hover();
await wait(300);
light.inactiveHover = await lightInactive.evaluate((el) => {
  const cs = getComputedStyle(el);
  return { color: cs.color, bg: cs.backgroundColor };
});
await page.mouse.move(900, 500);
await wait(250);

const lightSearch = page.locator('.bento-canvas form input[type="search"]').first();
light.searchRest = await lightSearch.evaluate((el) => {
  const cs = getComputedStyle(el);
  return { bg: cs.backgroundColor, border: cs.borderTopColor, shadow: cs.boxShadow };
});
await lightSearch.focus();
await wait(250);
light.searchFocus = await lightSearch.evaluate((el) => {
  const cs = getComputedStyle(el);
  return { bg: cs.backgroundColor, border: cs.borderTopColor, shadow: cs.boxShadow };
});
await lightSearch.fill("What");
await wait(1400);
await snap("light-search");
const lightResult = page.locator(".bento-canvas form > .bento-card button").first();
if (await lightResult.count()) {
  await lightResult.click();
  await wait(1000);
  light.searchHandoff = await page.evaluate(() => ({
    activeNav: document
      .querySelector('aside button[aria-current="page"]')
      ?.getAttribute("aria-label"),
    h1: document.querySelector("h1")?.textContent?.trim(),
    historySearch:
      document.querySelector('.bento-canvas input[type="search"]')?.value ?? null,
  }));
  await snap("light-history-search");
} else {
  light.searchHandoff = null;
}
await nav("Home");

for (const [label, file] of [
  ["Formats", "formats"],
  ["Dictionary", "dictionary"],
  ["Shortcuts", "shortcuts"],
  ["History", "history"],
]) {
  await nav(label);
  await snap(`light-${file}`);
  const layout = await checkLayout(`light-${file}`);
  if (
    layout.doc[0] > layout.doc[1] + 1 ||
    (layout.scroller && layout.scroller.sw > layout.scroller.cw + 1) ||
    layout.beyond.length
  )
    settings.overflow.push(layout);
  if (label === "Formats") {
    light.formats = await page.evaluate(() => {
      const badge = document.querySelector(".bg-chip-active");
      const activeTile = document.querySelector(".bg-pill-active");
      const cs = (el) => {
        if (!el) return null;
        const s = getComputedStyle(el);
        return {
          bg: s.backgroundColor,
          color: s.color,
          border: s.borderTopColor,
          shadow: s.boxShadow,
        };
      };
      return { badge: cs(badge), activeTile: cs(activeTile) };
    });
    light.dialog = await captureDialog("light-format-dialog");
  }
}

await captureSettings("light", "light");
await captureModels("light", "light");

settings.tabs = tabReport;
await setThemeTo("dark");
await nav("Home");
settings.finalTheme = await themeNow();
settings.pageUrls = pages.map((p) => p.url());
settings.logs = logs;
fs.writeFileSync(
  path.join(OUT, "report.json"),
  JSON.stringify(settings, null, 2),
);
console.log(
  JSON.stringify(
    {
      darkTheme: settings.dark.theme,
      lightTheme: settings.light.theme,
      finalTheme: settings.finalTheme,
      overflow: settings.overflow,
      tabs: settings.tabs,
      logs,
      darkKey: {
        canvas: settings.dark.canvas,
        aside: settings.dark.aside,
        activeNav: settings.dark.activeNav,
        navGeometry: settings.dark.navGeometry,
        searchResults: settings.dark.searchResults,
        searchHandoff: settings.dark.searchHandoff,
        models: settings.dark.models,
        dialog: settings.dark.dialog,
      },
      lightKey: {
        canvas: settings.light.canvas,
        aside: settings.light.aside,
        activeNav: settings.light.activeNav,
        navGeometry: settings.light.navGeometry,
        searchHandoff: settings.light.searchHandoff,
        dialog: settings.light.dialog,
      },
    },
    null,
    2,
  ),
);
await browser.close();
