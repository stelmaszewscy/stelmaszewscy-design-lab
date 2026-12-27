import { chromium } from "playwright";

const base = "http://127.0.0.1:4173";
const pages = [
  { name: "strona główna", path: "/index.html", ready: "#grid a.card", min: 1, expectedSchemeNodes: 15, expectedSchemeLinks: 8 },
  { name: "karta osoby", path: "/osoba.html?id=jan-stelmaszewski", ready: "#app .ped .p", min: 15, expectedTopola: true },
  { name: "karta dziecka", path: "/osoba-2.html?id=agnieszka-stelmaszewska", ready: "#app .hero h1", min: 1, expectedFallbacks: 2 },
  { name: "drzewo rodziny", path: "/rodzina.html?id=stelmaszewski", ready: "#app ol.chain > li", min: 1 },
  { name: "źródła", path: "/zrodla.html", ready: "#legend .lg", min: 3 },
  { name: "o autorze", path: "/o-autorze.html", ready: ".sepia-links a", min: 2 },
];

const browser = await chromium.launch({ headless: true });
const failures = [];
let passed = 0;

try {
  for (const item of pages) {
    for (const viewport of [
      { label: "desktop", width: 1365, height: 900 },
      { label: "mobile", width: 390, height: 844 },
    ]) {
      const page = await browser.newPage({ viewport: { width: viewport.width, height: viewport.height } });
      const errors = [];
      page.on("pageerror", error => errors.push("JS: " + error.message));
      page.on("response", response => {
        if (response.url().startsWith(base) && response.status() >= 400 && !response.url().includes("/foto-2/")) {
          errors.push("HTTP " + response.status() + ": " + response.url());
        }
      });

      try {
        await page.goto(base + item.path, { waitUntil: "networkidle", timeout: 30000 });
        await page.waitForSelector(item.ready, { timeout: 15000 });
        if (item.expectedTopola) {
          await page.waitForFunction(() => {
            const status = document.querySelector("#gedcom-viewer .gedcom-status");
            return status && status.textContent.includes("osób widocznych");
          }, null, { timeout: 30000 });
          const childrenExpanders = page.locator("#gedcom-viewer .expander[data-state='plus'][data-slot='children']");
          if (await childrenExpanders.count() < 1) {
            errors.push("Topola: brak zwiniętych gałęzi dzieci w widoku przodków");
          } else {
            const expander = childrenExpanders.first();
            const key = await expander.getAttribute("data-expander-key");
            const beforeCount = await page.locator("#gedcom-viewer .person-region").count();
            await expander.click();
            await page.waitForFunction(({ key, beforeCount }) => {
              const control = [...document.querySelectorAll("#gedcom-viewer .expander")]
                .find(node => node.getAttribute("data-expander-key") === key);
              return control && control.getAttribute("data-state") === "minus" &&
                document.querySelectorAll("#gedcom-viewer .person-region").length > beforeCount;
            }, { key, beforeCount }, { timeout: 10000 });
            await page.locator("#gedcom-viewer .expander[data-expander-key]").evaluateAll((nodes, targetKey) => {
              const control = nodes.find(node => node.getAttribute("data-expander-key") === targetKey);
              if (control) control.dispatchEvent(new MouseEvent("click", { bubbles: true }));
            }, key);
            await page.waitForFunction(beforeCount => {
              return document.querySelectorAll("#gedcom-viewer .person-region").length === beforeCount;
            }, beforeCount, { timeout: 10000 });
          }
        }
        if (item.expectedSchemeNodes) await page.locator("#schematBox").evaluate(box => { box.open = true; });
        if (item.expectedFallbacks) {
          await page.waitForFunction(count => document.querySelectorAll(".portrait-fallback").length >= count, item.expectedFallbacks);
        }
        const result = await page.evaluate(({ selector }) => {
          const links = [...document.querySelectorAll('link[rel="stylesheet"]')].map(link => link.getAttribute("href") || "");
          return {
            title: document.title,
            count: document.querySelectorAll(selector).length,
            fallbacks: document.querySelectorAll(".portrait-fallback").length,
            schemeNodes: document.querySelectorAll("#schemat .sbox").length,
            schemeLinks: document.querySelectorAll("#schemat a.sbox").length,
            schemeWidths: [...document.querySelectorAll("#schemat .sbox")].map(node => Math.round(node.getBoundingClientRect().width)),
            schemeOverflow: (() => { const el = document.querySelector(".schemat-inner"); return el ? el.scrollWidth - el.clientWidth : -1; })(),
            hasMainCss: links.some(href => href.startsWith("style.css")),
            hasPrintCss: links.some(href => href.startsWith("druk.css")),
            cssRuleCounts: [...document.styleSheets].map(sheet => { try { return sheet.cssRules.length; } catch { return -1; } }),
          };
        }, { selector: item.ready });

        if (!result.title) errors.push("brak tytułu dokumentu");
        if (result.count < item.min) errors.push("za mało elementów kontrolnych: " + result.count);
        if (item.expectedFallbacks && result.fallbacks < item.expectedFallbacks) errors.push("brak oczekiwanych placeholderów zdjęć: " + result.fallbacks);
        if (item.expectedSchemeNodes && result.schemeNodes !== item.expectedSchemeNodes) errors.push("schemat pokrewieństwa: oczekiwano " + item.expectedSchemeNodes + " węzłów, jest " + result.schemeNodes);
        if (item.expectedSchemeLinks && result.schemeLinks !== item.expectedSchemeLinks) errors.push("schemat pokrewieństwa: oczekiwano " + item.expectedSchemeLinks + " linków, jest " + result.schemeLinks);
        if (item.expectedSchemeNodes && result.schemeWidths.some(width => width < 70)) errors.push("schemat pokrewieństwa ma zbyt wąski kafelek: " + result.schemeWidths.join(","));
        if (item.expectedSchemeNodes && result.schemeOverflow > 2) errors.push("schemat pokrewieństwa wychodzi poza obszar: " + result.schemeOverflow + " px");
        if (!result.hasMainCss || !result.hasPrintCss) errors.push("brak jednego z dwóch arkuszy CSS");
        if (result.cssRuleCounts.length < 2 || result.cssRuleCounts.some(count => count < 1)) errors.push("arkusz CSS nie został poprawnie sparsowany: " + result.cssRuleCounts.join(","));

        await page.emulateMedia({ media: "print" });
        const pdf = await page.pdf({ format: "A4", printBackground: true });
        if (pdf.length < 1000) errors.push("pusty lub niekompletny PDF");
        await page.emulateMedia({ media: "screen" });

        if (errors.length) failures.push(item.name + " / " + viewport.label + ": " + errors.join("; "));
        else {
          passed++;
          console.log("PASS " + item.name + " / " + viewport.label + " (PDF " + pdf.length + " B)");
        }
      } catch (error) {
        failures.push(item.name + " / " + viewport.label + ": " + error.message);
      } finally {
        await page.close();
      }
    }
  }
} finally {
  await browser.close();
}

console.log("Wynik: " + passed + "/" + (pages.length * 2) + " testów ekranowych; PDF sprawdzony dla każdej strony.");
if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
