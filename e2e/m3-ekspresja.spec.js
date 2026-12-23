import { test, expect } from "@playwright/test";

// „Expressive” w Material 3: kontrast wielkości pisma, kształty, falisty postęp, drugi akcent.
const dzien = (za) => {
  const d = new Date();
  d.setDate(d.getDate() + za);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const ROK = new Date().getFullYear();
const GROZNY = 'Bliska <img src=x onerror="window.__xss=1"> premiera';
const FILMY = [
  { uuid: "m-1", title: "Obejrzany", status: "watched", rating: 4, watch_date: `${ROK}-01-02 12:00:00`, release_date: "2020-01-01", runtime: 120 },
  { uuid: "m-2", title: "Obejrzany drugi", status: "watched", rating: 5, watch_date: `${ROK}-01-03 12:00:00`, release_date: "2020-01-01", runtime: 120 },
  { uuid: "m-3", title: "Daleka premiera", status: "watchlist", release_date: dzien(400) },
  { uuid: "m-4", title: GROZNY, status: "watchlist", release_date: dzien(12) },
];
const SERIALE = [{
  uuid: "s-1", title: "Serial testowy", status: "watching", total_seasons: 2, latest_season: 2, latest_episode: 1, watched_count: 3,
  season_ep_counts: { 1: 2, 2: 4 },
  episodes_watched: [[1, 1], [1, 2], [2, 1]].map(([season, episode]) => ({ season, episode, created_at: `${ROK}-01-03 10:00:00` })),
}];

async function otworz(page, { szerokosc = 412, filmy = FILMY } = {}) {
  await page.setViewportSize({ width: szerokosc, height: 915 });
  await page.addInitScript((baza) => {
    localStorage.setItem("cinelog_database", JSON.stringify(baza));
    localStorage.setItem("cinelog_active_mode", "client");
    localStorage.setItem("cinelog_user_imported", "true");
    localStorage.setItem("vod-country", "PL");
  }, { updated_at: "2026-12-01T10:00:00.000Z", movies: filmy, shows: SERIALE });
  await page.route(/^https:\/\/(www\.googleapis\.com|api\.themoviedb\.org|www\.omdbapi\.com|api\.tvmaze\.com)\//, (r) => r.abort());
  await page.route("**/api/**", (r) => (r.request().url().includes("themoviedb") ? r.fallback() : r.abort()));
  await page.goto("/");
  await expect(page.locator("#m3-movies-grid .m3-card")).toHaveCount(filmy.length);
}

const kliknij = (page, id) => page.evaluate((i) => document.getElementById(i).click(), id);
const pismo = (lokator) => lokator.evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
const styl = (lokator, cecha) => lokator.evaluate((e, c) => getComputedStyle(e)[c], cecha);
const kolorRoli = (page, rola) => page.evaluate((r) => {
  const e = document.createElement("i");
  e.style.color = `var(--md-sys-color-${r})`;
  document.body.append(e);
  const kolor = getComputedStyle(e).color;
  e.remove();
  return kolor;
}, rola);

test.describe("Ekspresja M3", () => {
  test.use({ serviceWorkers: "block" });

  for (const szerokosc of [360, 412, 1440]) {
    test(`biblioteka zaczyna się dużą liczbą pozycji (${szerokosc} px)`, async ({ page }) => {
      await otworz(page, { szerokosc });
      const naglowek = page.locator("#m3-library-headline");
      await expect(naglowek.locator("#m3-visible-count")).toHaveText("4");
      await expect(naglowek).toContainText("filmy");
      expect(await pismo(page.locator("#m3-visible-count"))).toBeGreaterThanOrEqual(45);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

      await page.locator("#m3-search-input").fill("Obejrzany drugi");
      await expect(naglowek).toContainText("1");
      await expect(naglowek).toContainText("film");
      await page.locator("#m3-search-input").fill("");

      await kliknij(page, "m3-mode-shows");
      await expect(page.locator("#m3-visible-count")).toHaveText("1");
      await expect(naglowek).toContainText("serial");
      await page.evaluate(() => window.switchTab("upcoming"));
      await expect(naglowek).toBeHidden();
    });
  }

  test("najbliższa premiera ma wyróżnioną kartę z odliczaniem", async ({ page }) => {
    await otworz(page);
    await page.evaluate(() => window.switchTab("upcoming"));
    const karta = page.locator(".m3-upcoming-hero");
    await expect(karta).toHaveCount(1);
    await expect(karta).toContainText(GROZNY);
    await expect(karta.locator(".m3-upcoming-hero-number")).toHaveText("12");
    await expect(karta).toContainText("dni");
    expect(await pismo(karta.locator(".m3-upcoming-hero-number"))).toBeGreaterThanOrEqual(57);
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    await expect(page.locator(".m3-upcoming-card:not(.m3-upcoming-hero)")).toHaveCount(1);

    await page.locator("#m3-upcoming-filter-tv").click();
    await expect(karta).toHaveCount(0);
    await page.locator("#m3-upcoming-filter-all").click();
    await karta.click();
    await expect(page.locator(".m3-bottom-sheet.active #m3-detail-plot")).toBeVisible();
  });

  test("premiera dzisiaj: słowo zamiast zera", async ({ page }) => {
    await otworz(page, { filmy: [{ uuid: "m-9", title: "Dzisiejszy", status: "watchlist", release_date: dzien(0) }] });
    await page.evaluate(() => window.switchTab("upcoming"));
    await expect(page.locator(".m3-upcoming-hero-number")).toHaveText("Dziś");
  });

  test("statystyki: jedna liczba dominuje, zapis dziesiętny po polsku, oś w całych liczbach", async ({ page }) => {
    await otworz(page);
    await kliknij(page, "m3-btn-open-analytics");
    const czas = page.locator("#m3-analytics-time-count");
    await expect(czas).toHaveText("4h");
    const reszta = await Promise.all(["total-count", "watched-count", "avg-rating", "fav-count", "watchlist-count"].map((i) => pismo(page.locator(`#m3-analytics-${i}`))));
    expect(await pismo(czas)).toBeGreaterThanOrEqual(1.8 * Math.max(...reszta));
    await expect(page.locator("#m3-analytics-avg-rating")).toHaveText("4,5★");
    await expect.poll(() => page.evaluate(() => {
      const w = window.Chart?.getChart("m3RatingsChart");
      return w ? w.scales.y.ticks.every((t) => Number.isInteger(t.value)) : "brak wykresu";
    })).toBe(true);
  });

  test("falisty postęp w wyzwaniu i w sezonie podaje wartość czytnikom", async ({ page }) => {
    await otworz(page);
    await kliknij(page, "m3-btn-open-analytics");
    const cel = page.locator("#m3-analytics-yearly-goal-box .m3-wavy-progress");
    await expect(cel).toHaveAttribute("role", "progressbar");
    await expect(cel).toHaveAttribute("aria-valuenow", "4");
    await expect(cel).toHaveAccessibleName(/.+/);
    await kliknij(page, "m3-sheet-analytics-close");

    await kliknij(page, "m3-mode-shows");
    await page.locator("#m3-shows-grid .m3-card").first().click();
    const sezon = page.locator("#m3-season-progress .m3-wavy-progress");
    await expect(sezon).toHaveAttribute("aria-valuenow", "25");
    // Okno przerysowuje pasek po dociągnięciu danych; styl odłączonego elementu jest pusty.
    await expect.poll(() => styl(sezon.locator(".m3-wavy-progress-active"), "maskImage")).toContain("url(");
    await page.locator("#tab-season-1").click();
    await expect(sezon).toHaveAttribute("aria-valuenow", "100");
  });

  test("ukończony sezon ma drugi kolor akcentu, a wybrany inny kształt", async ({ page }) => {
    await otworz(page);
    await kliknij(page, "m3-mode-shows");
    await page.locator("#m3-shows-grid .m3-card").first().click();
    const [pierwszy, drugi] = [page.locator("#tab-season-1"), page.locator("#tab-season-2")];
    await expect(pierwszy).toHaveClass(/complete/);
    await expect(drugi).not.toHaveClass(/complete/);
    await expect(drugi).toHaveClass(/active/);
    const akcent = await kolorRoli(page, "tertiary-container");
    await expect.poll(() => styl(pierwszy, "backgroundColor")).toBe(akcent);
    const wybrany = await kolorRoli(page, "primary");
    await expect.poll(() => styl(drugi, "backgroundColor")).toBe(wybrany);
    expect(await styl(pierwszy, "borderTopLeftRadius")).not.toBe(await styl(drugi, "borderTopLeftRadius"));
  });

  test("wybrany filtr zmienia kształt", async ({ page }) => {
    await otworz(page);
    const rogi = await page.evaluate(() => ["[data-vod='all']", "#m3-chip-my-vod"].map((s) => getComputedStyle(document.querySelector(`.m3-vod-chip${s}`)).borderTopLeftRadius));
    expect(rogi[0]).not.toBe(rogi[1]);
  });

  test("odznaki reżyserów mają ozdobny kształt", async ({ page }) => {
    await otworz(page);
    await kliknij(page, "m3-btn-open-analytics");
    const odznaka = page.locator("#m3-analytics-directors-grid .m3-director-medal").first();
    await expect(odznaka).toBeVisible();
    expect(await styl(odznaka, "clipPath")).toContain("polygon(");
  });
});
