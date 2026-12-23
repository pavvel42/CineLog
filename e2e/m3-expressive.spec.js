import { test, expect } from "@playwright/test";

// Zgodność z Material 3 Expressive: role kolorów z koloru przewodniego, kształty, wymiary, ruch.
const FILMY = Array.from({ length: 24 }, (_, i) => ({
  uuid: `m-${i}`, title: `Film testowy numer ${i}`, status: i % 2 ? "watched" : "watchlist",
  follow_date: `2026-01-${String(i + 1).padStart(2, "0")} 12:00:00`, release_date: "2020-01-01", rating: i % 2 ? 4 : null,
}));

async function otworz(page, { seed, motyw = "dark", szerokosc = 412, wysokosc = 915, extra = {} } = {}) {
  await page.setViewportSize({ width: szerokosc, height: wysokosc });
  await page.addInitScript(({ filmy, seed, motyw, extra }) => {
    localStorage.setItem("cinelog_database", JSON.stringify({ updated_at: "2026-12-01T10:00:00.000Z", movies: filmy, shows: [] }));
    localStorage.setItem("cinelog_active_mode", "client");
    localStorage.setItem("cinelog_user_imported", "true");
    localStorage.setItem("cinelog_theme_mode", motyw);
    if (seed) localStorage.setItem("cinelog_color_seed", seed);
    for (const [k, v] of Object.entries(extra)) localStorage.setItem(k, v);
  }, { filmy: FILMY, seed, motyw, extra });
  await page.route("https://www.googleapis.com/**", (r) => r.abort());
  await page.route("**/api/**", (r) => r.abort());
  await page.goto("/");
  await expect(page.locator("#m3-movies-grid .m3-card")).toHaveCount(FILMY.length);
}

const role = (page, nazwy) => page.evaluate((n) => {
  const s = getComputedStyle(document.documentElement);
  return Object.fromEntries(n.map((x) => [x, s.getPropertyValue(`--md-sys-color-${x}`).trim()]));
}, nazwy);

const ROLE = ["primary", "secondary-container", "tertiary", "surface", "surface-container", "outline-variant"];
const PARY = [["on-primary", "primary"], ["on-primary-container", "primary-container"], ["on-secondary-container", "secondary-container"],
  ["on-tertiary-container", "tertiary-container"], ["on-error-container", "error-container"], ["on-surface", "surface"],
  ["on-surface-variant", "surface-container-highest"], ["inverse-on-surface", "inverse-surface"],
  ["on-success-container", "success-container"], ["on-warning-container", "warning-container"], ["on-info-container", "info-container"],
  ["on-favorite-container", "favorite-container"], ["success", "surface-container"], ["warning", "surface-container"],
  ["success", "success-container"], ["warning", "warning-container"], ["info", "info-container"],
  ["favorite", "favorite-container"], ["primary", "surface-container-highest"], ["on-success", "success"], ["on-warning", "warning"], ["on-error", "error"], ["on-secondary", "secondary"]];

test.describe("Material 3 Expressive", () => {
  test.use({ serviceWorkers: "block" });

  test("kolor przewodni zmienia całą paletę, nie tylko primary", async ({ browser }) => {
    const wyniki = [];
    for (const seed of ["#9333ea", "#059669"]) {
      const ctx = await browser.newContext({ serviceWorkers: "block" });
      const page = await ctx.newPage();
      await otworz(page, { seed });
      wyniki.push(await role(page, ROLE));
      await ctx.close();
    }
    for (const r of ROLE) expect(wyniki[0][r], r).not.toBe(wyniki[1][r]);
  });

  for (const motyw of ["dark", "light"]) {
    test(`pary kolorów mają kontrast co najmniej 4.5:1 (${motyw})`, async ({ page }) => {
      for (const seed of ["#9333ea", "#d97706"]) {
        await otworz(page, { seed, motyw });
        const slabe = await page.evaluate((pary) => {
          const c = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
          const st = getComputedStyle(document.documentElement);
          const lum = (n) => {
            const v = st.getPropertyValue(`--md-sys-color-${n}`).trim();
            if (!v) return null;
            c.fillStyle = v; c.fillRect(0, 0, 1, 1);
            const [r, g, b] = [...c.getImageData(0, 0, 1, 1).data].map((x) => { x /= 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
            return 0.2126 * r + 0.7152 * g + 0.0722 * b;
          };
          return pary.map(([a, b]) => { const [x, y] = [lum(a), lum(b)]; return [a, b, x === null || y === null ? 0 : (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)]; }).filter(([, , k]) => k < 4.5);
        }, PARY);
        expect(slabe, seed).toEqual([]);
      }
    });
  }

  test("motyw i paleta są ustawione, zanim załaduje się aplikacja", async ({ page }) => {
    await otworz(page, { seed: "#059669", motyw: "light" });
    const docelowe = await role(page, ROLE);
    await page.route("**/app.min.js*", (r) => r.abort());
    await page.reload();
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe("light");
    expect(await role(page, ROLE)).toEqual(docelowe);
  });

  for (const motyw of ["dark", "light"]) {
    test(`paleta startowa w CSS zgadza się z wyliczoną dla domyślnego koloru (${motyw})`, async ({ page }) => {
      await otworz(page, { motyw });
      const [css, js] = await page.evaluate(() => {
        const cache = JSON.parse(localStorage.getItem("cinelog_palette"));
        const root = document.documentElement;
        root.removeAttribute("style");
        const st = getComputedStyle(root);
        const oczekiwane = cache[root.dataset.theme];
        return [Object.fromEntries(Object.keys(oczekiwane).map((r) => [r, st.getPropertyValue(`--md-sys-color-${r}`).trim()])), oczekiwane];
      });
      expect(css).toEqual(js);
    });
  }

  test("wszystkie użyte tokeny --md-* istnieją", async ({ page }) => {
    await otworz(page);
    const brak = await page.evaluate(async () => {
      const css = await (await fetch("static/css/style.css")).text();
      const uzyte = new Set([...(css + document.documentElement.innerHTML).matchAll(/var\((--md-[a-z0-9-]+)/g)].map((m) => m[1]));
      const st = getComputedStyle(document.documentElement);
      return [...uzyte].filter((t) => !st.getPropertyValue(t).trim());
    });
    expect(brak).toEqual([]);
  });

  for (const szerokosc of [360, 412]) {
    test(`dolna nawigacja: 64 dp, jednowierszowe etykiety, brak poziomego przewijania (${szerokosc})`, async ({ page }) => {
      await otworz(page, { szerokosc });
      const stan = await page.evaluate(() => ({
        wys: document.querySelector(".m3-bottom-nav").getBoundingClientRect().height,
        etykiety: [...document.querySelectorAll(".m3-bottom-nav-item > span")].map((e) => [e.innerText, Math.round(e.getBoundingClientRect().height), e.scrollWidth <= e.clientWidth + 1, parseFloat(getComputedStyle(e).fontSize)]),
        nadmiar: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }));
      expect(stan.wys).toBe(64);
      for (const [t, wys, miesci, rozmiar] of stan.etykiety) {
        expect(wys, t).toBeLessThanOrEqual(18);
        expect(miesci, t).toBe(true);
        expect(rozmiar, t).toBeGreaterThanOrEqual(12);
      }
      expect(stan.nadmiar).toBeLessThanOrEqual(0);
    });
  }

  test("wymiary: wyszukiwarka 56 dp, FAB 56 dp, przyciski karty 40 dp, gwiazdki do trafienia palcem", async ({ page }) => {
    await otworz(page);
    const wys = (s) => page.locator(s).first().evaluate((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });
    expect((await wys(".m3-search-bar"))[1]).toBe(56);
    expect((await wys("#m3-fab-add"))[1]).toBe(56);
    expect(await wys(".m3-card-fav-btn")).toEqual([40, 40]);
    const gwiazdka = await wys(".m3-card .m3-star");
    expect(Math.min(...gwiazdka)).toBeGreaterThanOrEqual(24);
    for (const id of ["#m3-mobile-analytics", "#m3-mobile-theme-toggle", "#m3-mobile-btn-shows"]) expect((await wys(id))[1], id).toBeGreaterThanOrEqual(40);
  });

  test("„Dla Ciebie”: przycisk wysyłania nie jest zasłonięty", async ({ page }) => {
    await otworz(page);
    await page.locator('.m3-bottom-nav-item[data-tab="recommendations"]').click();
    const wyslij = page.locator("#m3-rec-ai-send-btn");
    await expect(wyslij).toBeVisible();
    await expect(page.locator("#m3-fab-add")).toBeHidden();
    await wyslij.click({ trial: true });
    await page.locator('.m3-bottom-nav-item[data-tab="all"]').click();
    await expect(page.locator("#m3-fab-add")).toBeVisible();
  });

  for (const szerokosc of [360, 412, 1440]) {
    test(`pasek filtrów: równe 40 dp, sortowanie nieucięte (${szerokosc})`, async ({ page }) => {
      await otworz(page, { szerokosc });
      const stan = await page.evaluate(() => {
        const el = [...document.querySelectorAll(".m3-vod-chip"), document.getElementById("m3-sort-select")].filter((e) => e.offsetParent);
        const s = document.getElementById("m3-sort-select"); const st = getComputedStyle(s);
        const c = document.createElement("canvas").getContext("2d"); c.font = `${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;
        return { wysokosci: [...new Set(el.map((e) => Math.round(e.getBoundingClientRect().height)))],
          tekst: c.measureText(s.selectedOptions[0].text).width, miejsce: s.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight) };
      });
      expect(stan.wysokosci).toEqual([40]);
      expect(stan.miejsce).toBeGreaterThanOrEqual(Math.floor(stan.tekst));
    });
  }

  for (const szerokosc of [360, 412]) {
    test(`etykiety przycisków w arkuszach nie są ucięte (${szerokosc})`, async ({ page }) => {
      await otworz(page, { szerokosc });
      for (const [otwarcie, arkusz] of [["#m3-mobile-cloud-sync", "#m3-sheet-cloud-sync"], ["#m3-mobile-theme-toggle", null]]) {
        await page.locator(otwarcie).click();
        const otwarty = page.locator(".m3-bottom-sheet.active");
        await expect(otwarty).toHaveCount(1);
        if (arkusz) await expect(page.locator(arkusz)).toHaveClass(/active/);
        const uciete = await otwarty.evaluate((s) => [...s.querySelectorAll("button, a.m3-chip, button > span, a.m3-chip > span")]
          .filter((e) => e.offsetParent && !e.classList.contains("material-symbols-rounded") && e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0)
          .map((e) => e.innerText.trim()));
        expect(uciete, otwarcie).toEqual([]);
        await page.reload();
      }
    });
  }

  for (const szerokosc of [360, 412]) {
    test(`„Dla Ciebie”: etykiety filtrów propozycji nie są ucięte (${szerokosc})`, async ({ page }) => {
      await otworz(page, { szerokosc });
      await page.locator('.m3-bottom-nav-item[data-tab="recommendations"]').click();
      await expect(page.locator("#m3-rec-filter-all")).toBeVisible();
      const uciete = await page.evaluate(() => [...document.querySelectorAll("[data-rec-filter]")]
        .filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 1).map((e) => e.innerText.trim()));
      expect(uciete).toEqual([]);
    });
  }

  test("„Wyczyść” pojawia się dopiero po wpisaniu tekstu i działa", async ({ page }) => {
    await otworz(page);
    await expect(page.locator("#m3-search-clear")).toBeHidden();
    await page.locator("#m3-search-input").fill("numer 3");
    await expect(page.locator("#m3-movies-grid .m3-card")).toHaveCount(1);
    await page.getByRole("button", { name: "Wyczyść" }).click();
    await expect(page.locator("#m3-search-clear")).toBeHidden();
    await expect(page.locator("#m3-movies-grid .m3-card")).toHaveCount(FILMY.length);
  });

  test("FAB zwija się przy przewijaniu w dół i nie zasłania ostatniej karty", async ({ page }) => {
    await otworz(page);
    const szer = () => page.locator("#m3-fab-add").evaluate((e) => Math.round(e.getBoundingClientRect().width));
    expect(await szer()).toBeGreaterThan(100);
    await page.mouse.move(200, 500);
    await page.mouse.wheel(0, 700);
    await expect.poll(szer).toBe(56);
    await page.mouse.wheel(0, -300);
    await expect.poll(szer).toBeGreaterThan(100);
    await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }));
    const [dol, gora] = await page.evaluate(() => [
      [...document.querySelectorAll("#m3-movies-grid .m3-card")].at(-1).getBoundingClientRect().bottom,
      document.getElementById("m3-fab-add").getBoundingClientRect().top]);
    expect(dol).toBeLessThanOrEqual(gora);
  });

  test("szyna nawigacji zwija się na desktopie i pamięta wybór", async ({ page }) => {
    await otworz(page, { szerokosc: 1440, wysokosc: 900 });
    const szer = () => page.locator(".m3-navigation-drawer").evaluate((e) => Math.round(e.getBoundingClientRect().width));
    await expect.poll(szer).toBe(280);
    await page.getByRole("button", { name: "Zwiń menu" }).click();
    await expect.poll(szer).toBe(96);
    await page.reload();
    await expect(page.locator("#m3-movies-grid .m3-card")).toHaveCount(FILMY.length);
    await expect.poll(szer).toBe(96);
    await page.locator('#m3-nav-movies [data-tab="watched"]').click();
    await expect(page.locator("#m3-movies-grid .m3-card")).toHaveCount(12);
    await page.getByRole("button", { name: "Rozwiń menu" }).click();
    await expect.poll(szer).toBe(280);
  });

  test("ograniczony ruch wyłącza animacje", async ({ browser }) => {
    const ctx = await browser.newContext({ serviceWorkers: "block", reducedMotion: "reduce" });
    const page = await ctx.newPage();
    await otworz(page);
    const czas = await page.locator(".m3-card").first().evaluate((e) => Math.max(...getComputedStyle(e).transitionDuration.split(",").map(parseFloat)));
    expect(czas).toBeLessThanOrEqual(0.01);
    await ctx.close();
  });
});
