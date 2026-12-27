import { chromium } from "playwright-core";
const browser = await chromium.connectOverCDP("http://localhost:9222");
const page = browser
  .contexts()
  .flatMap((c) => c.pages())
  .find((p) => !p.url().includes("overlay"));
await page.locator('aside button[aria-label="Settings"]').click();
await page.waitForTimeout(600);
const info = await page.evaluate(() => {
  const canvas = document.querySelector(".bento-canvas");
  const allButtons = Array.from(canvas.querySelectorAll("button")).map((b) => ({
    text: b.textContent.trim().replace(/\s+/g, " ").slice(0, 40),
    cls: b.className.slice(0, 100),
    parentCls: b.parentElement?.className.slice(0, 80),
  }));
  return {
    h1: Array.from(canvas.querySelectorAll("h1,h2")).map((e) => e.textContent.trim()).slice(0, 10),
    buttons: allButtons.slice(0, 45),
    scrollHeight: canvas.scrollHeight,
  };
});
console.log(JSON.stringify(info, null, 2));
await browser.close();
