import { test, expect } from "@playwright/test";

// Zakładka „Nadchodzące” w trybie klienta: sprawdzała tylko 25 pierwszych seriali biblioteki,
// a nagłówek „W tym tygodniu (1)” nie liczył premiery pokazanej wyżej na dużej karcie.
const dzien = (za) => {
  const d = new Date();
  d.setDate(d.getDate() + za);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const film = (nr, title, za) => ({ uuid: `m-${nr}`, title, status: "watchlist", release_date: dzien(za) });
const serial = (nr) => ({ uuid: `s-${nr}`, title: `Serial ${nr}`, tmdb_id: 1000 + nr, status: "watching", episodes_watched: [] });

/**
 * @param {import("@playwright/test").Page} page
 * @param {{movies?: object[], shows?: object[], premiery?: Record<number, string>, szerokosc?: number, tryb?: "movies"|"shows"}} opcje
 *   premiery: tmdb_id → data następnego odcinka
 */
async function otworzPremiery(page, { movies = [], shows = [], premiery = {}, szerokosc = 1440, tryb = "movies" }) {
  const ruch = { naraz: 0, najwiecej: 0, zapytania: [] };
  await page.setViewportSize({ width: szerokosc, height: 900 });
  await page.addInitScript((baza) => {
    localStorage.setItem("cinelog_database", JSON.stringify(baza));
    localStorage.setItem("cinelog_active_mode", "client");
    localStorage.setItem("cinelog_user_imported", "true");
    localStorage.setItem("cinelog_tmdb_key", "klucz-testowy");
    localStorage.setItem("vod-country", "PL");
  }, { updated_at: "2026-12-01T10:00:00.000Z", movies, shows });
  await page.route("**/api/**", (r) => r.abort());
  await page.route((url) => url.hostname === "api.themoviedb.org", async (route) => {
    const id = Number(new URL(route.request().url()).pathname.match(/^\/3\/tv\/(\d+)$/)?.[1]);
    if (!id) return route.fulfill({ json: { results: [] } });
    ruch.zapytania.push(id);
    ruch.naraz += 1;
    ruch.najwiecej = Math.max(ruch.najwiecej, ruch.naraz);
    await new Promise((r) => setTimeout(r, 30));
    ruch.naraz -= 1;
    const next = premiery[id] ? { air_date: premiery[id], season_number: 2, episode_number: 1, name: "Powrót" } : null;
    return route.fulfill({ json: { id, status: "Ended", next_episode_to_air: next } });
  });
  await page.goto(`/?mode=${tryb}&tab=upcoming`);
  await expect(page.locator(".m3-upcoming-hero")).toBeVisible({ timeout: 15_000 });
  return ruch;
}

const sekcja = (page, tytul) => page.locator(".m3-upcoming-section").filter({ hasText: tytul });

test.describe("Nadchodzące premiery", () => {
  test.use({ serviceWorkers: "block" });

  test("sprawdza wszystkie seriale biblioteki, nie tylko 25 pierwszych, i nie zasypuje TMDb", async ({ page }) => {
    const shows = Array.from({ length: 60 }, (_, i) => serial(i + 1));
    const ruch = await otworzPremiery(page, { tryb: "shows", shows, premiery: { 1003: dzien(3), 1060: dzien(50) } });
    await expect(page.locator(".m3-upcoming-hero")).toContainText("Serial 3");
    await expect(sekcja(page, "Później")).toContainText("Serial 60");
    expect(new Set(ruch.zapytania).size).toBe(60);
    expect(ruch.najwiecej).toBeLessThanOrEqual(8);
  });

  test("sekcja z terminem dużej karty mówi, że to pozostałe premiery", async ({ page }) => {
    await otworzPremiery(page, { movies: [film(1, "Pierwszy", 4), film(2, "Drugi", 4), film(3, "Trzeci", 20)] });
    await expect(page.locator(".m3-upcoming-hero")).toContainText("Pierwszy");
    await expect(page.locator(".m3-upcoming-section-header").first()).toContainText("Także w tym tygodniu");
    await expect(sekcja(page, "Także w tym tygodniu").locator(".m3-upcoming-card")).toHaveCount(1);
    await expect(sekcja(page, "W tym miesiącu")).toContainText("Trzeci");
    await expect(sekcja(page, "Także w tym miesiącu")).toHaveCount(0);
  });

  test("gdy najbliższa premiera jest później, tydzień się nie pojawia, a miesiąc jest „także”", async ({ page }) => {
    await otworzPremiery(page, { movies: [film(1, "Pierwszy", 12), film(2, "Drugi", 15)] });
    await expect(page.locator(".m3-upcoming-section-header")).toHaveCount(1);
    await expect(page.locator(".m3-upcoming-section-header")).toContainText("Także w tym miesiącu");
  });

  for (const szerokosc of [360, 1440]) {
    test(`duża karta wykorzystuje szerokość ekranu (${szerokosc} px)`, async ({ page }) => {
      await otworzPremiery(page, { szerokosc, movies: [film(1, "Bardzo długi tytuł najbliższej premiery w tej bibliotece", 4)] });
      const karta = await page.locator(".m3-upcoming-hero").boundingBox();
      const licznik = await page.locator(".m3-upcoming-hero-countdown").boundingBox();
      const tytul = await page.locator(".m3-upcoming-hero .m3-upcoming-title").boundingBox();
      if (szerokosc > 840) {
        expect(licznik.x).toBeGreaterThan(karta.x + karta.width / 2);
        expect(licznik.x).toBeGreaterThanOrEqual(tytul.x + tytul.width);
      } else {
        expect(licznik.y).toBeGreaterThanOrEqual(tytul.y + tytul.height - 1);
      }
      expect(licznik.x + licznik.width).toBeLessThanOrEqual(karta.x + karta.width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    });
  }
});
