import { test, expect } from "@playwright/test";

// Po aktualizacji service worker brał kod JS z sieci, a stronę i style z pamięci urządzenia:
// nowy ekran „Brak wyników” rysował się bez swoich stylów (wąska kolumna, stykające się przyciski).
const stan = (page) => page.evaluate(() => ({
  staraStrona: document.body.hasAttribute("data-stara-strona"),
  // Pozycja rzędu przycisków pochodzi wyłącznie z arkusza stylów.
  style: getComputedStyle(document.querySelector(".m3-fab-row")).position === "fixed",
}));

test.describe("Pierwsze otwarcie po aktualizacji aplikacji", () => {
  test.use({ serviceWorkers: "allow" });

  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    await page.waitForLoadState("networkidle");
    await page.evaluate(async () => {
      // Pamięć urządzenia sprzed aktualizacji: stara strona i stary arkusz stylów.
      // Stronę pobieramy innym adresem, żeby odświeżanie w tle nie nadpisało podłożonego wpisu.
      const strona = await (await fetch("/?zasiew=1")).text();
      const pamiec = await caches.open((await caches.keys()).find((k) => k.startsWith("cinelog-")));
      const wpis = (tresc, typ) => new Response(tresc, { headers: { "Content-Type": typ } });
      await pamiec.put(location.href, wpis(strona.replace("<body", '<body data-stara-strona="1"'), "text/html"));
      await pamiec.put(document.querySelector('link[href*="style.css"]').href, wpis("/* stary arkusz */", "text/css"));
    });
  });

  test("strona i style są tak samo świeże jak kod", async ({ page }) => {
    await page.reload();
    expect(await stan(page)).toEqual({ staraStrona: false, style: true });
  });

  test("bez sieci aplikacja nadal otwiera się z pamięci urządzenia", async ({ page, context }) => {
    await context.setOffline(true);
    await page.reload();
    expect(await stan(page)).toEqual({ staraStrona: true, style: false });
  });
});
