import { chromium } from "@playwright/test";

/**
 * A one-shot DOM probe for layout work.
 *
 * A screenshot says something is wrong; this says which rule actually landed
 * and why the page overflows, which is what a screenshot cannot.
 */

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
await page.goto("http://localhost:3000/runs", { waitUntil: "domcontentloaded" });
await page.waitForTimeout(700);

const result = await page.evaluate(() => {
  const pick = (selector) => {
    const element = document.querySelector(selector);
    if (element === null) return `${selector}: MISSING`;
    const style = getComputedStyle(element);
    return `${selector}: display=${style.display} padding=${style.padding} borderBottom=${style.borderBottom} minWidth=${style.minWidth}`;
  };
  const hasRule = (selector, property, expected) => {
    for (const sheet of document.styleSheets) {
      let rules;
      try {
        rules = sheet.cssRules;
      } catch {
        continue;
      }
      for (const rule of rules) {
        if (rule.selectorText === selector && rule.style.getPropertyValue(property) === expected) return true;
      }
    }
    return false;
  };
  return {
    scrollWidth: document.documentElement.scrollWidth,
    topbarHasSearch: Boolean(document.querySelector(".search-trigger")),
    topbarHasAvatar: Boolean(document.querySelector(".avatar")),
    breadcrumb: document.querySelector(".breadcrumbs")?.textContent,
    styles: [
      pick(".data-table"),
      pick(".data-table th"),
      pick(".data-table td"),
      pick(".data-table td small"),
      pick(".table-scroll"),
      pick(".main-content"),
      pick(".workspace"),
    ],
    rules: {
      smallBlock: hasRule(".data-table td small", "display", "block"),
      tableBorder: hasRule(".data-table td", "border-bottom", "1px solid var(--line)"),
      searchOverlay: hasRule(".search-overlay", "position", "fixed"),
    },
  };
});

console.log(JSON.stringify(result, null, 2));
await browser.close();