import { test, expect } from "@playwright/test";

// Przełącznik Filmy/Seriale i zakładki to dwa niezależne wybory: zmiana rodzaju zostawia w tej samej zakładce.
// Wcześniej każdy rodzaj pamiętał własną, więc przełączenie potrafiło przenieść np. z „Listy” do „Premier”.
const BAZA = {
  updated_at: "2026-12-01T10:00:00.000Z",
  movies: Array.from({ length: 30 }, (_, i) => ({ uuid: `m-${i}`, title: `Film ${i}`, tmdb_id: 1000 + i, status: i % 2 ? "watched" : "watchlist", is_favorite: i % 3 === 0, release_date: "2020-01-01" })),
  shows: Array.from({ length: 30 }, (_, i) => ({ uuid: `s-${i}`, title: `Serial ${i}`, tmdb_id: 2000 + i, status: i % 2 ? "watching" : "watchlist", is_favorite: i % 3 === 0, series_status: "Ended", episodes_watched: [] })),
};
const WIDOKI = { movies: "#m3-movies-grid", shows: "#m3-shows-grid", upcoming: "#m3-upcoming-container", recommendations: "#m3-recommendations-container" };

const URZADZENIA = [
  { nazwa: "telefon", ekran: { width: 412, height: 900 }, pozycja: ".m3-bottom-nav-item", tryb: "#m3-mobile-btn-", zakladki: ["all", "watched", "watchlist", "upcoming", "recommendations"] },
  { nazwa: "komputer", ekran: { width: 1280, height: 900 }, pozycja: ".m3-nav-item:visible", tryb: "#m3-mode-", zakladki: ["all", "watched", "watchlist", "favorites", "upcoming", "recommendations"] },
];

async function otworz(page, ekran, adres = "/?mode=movies") {
  await page.setViewportSize(ekran);
  await page.addInitScript((baza) => {
    if (localStorage.getItem("cinelog_database")) return;
    localStorage.setItem("cinelog_database", JSON.stringify(baza));
    localStorage.setItem("cinelog_active_mode", "client");
    localStorage.setItem("cinelog_user_imported", "true");
  }, BAZA);
  await page.route("**/api/**", (r) => r.abort());
  await page.route((url) => /(themoviedb|tmdb)\.org$/.test(url.hostname), (r) => r.abort());
  await page.goto(adres);
  await expect(page.locator(".m3-mode-btn.active").first()).toBeAttached();
}

/** Nazwa zakładki w danym trybie: filmy „Obejrzane” odpowiadają serialom „Oglądane”. */
const wTrybie = (zakladka, tryb) => (zakladka === "watched" && tryb === "shows" ? "watching" : zakladka);

async function sprawdz(page, u, tryb, zakladka, krok) {
  const widok = WIDOKI[zakladka] || WIDOKI[tryb];
  for (const selektor of Object.values(WIDOKI)) {
    await expect(page.locator(selektor), `${krok}: ${selektor}`).toBeVisible({ visible: selektor === widok });
  }
  await expect(page.locator(u.tryb + tryb), krok).toHaveAttribute("aria-pressed", "true");
  const zaznaczone = page.locator(u.pozycja).and(page.locator(".active"));
  await expect(zaznaczone, krok).toHaveCount(1);
  await expect(zaznaczone, krok).toHaveAttribute("data-tab", wTrybie(zakladka, tryb));
}

test.describe("Przełączanie zakładek i trybu Filmy/Seriale", () => {
  test.use({ serviceWorkers: "block" });

  for (const u of URZADZENIA) {
    test(`${u.nazwa}: każde przejście między zakładkami i trybami pokazuje właściwy widok`, async ({ page }) => {
      test.setTimeout(90_000);
      await otworz(page, u.ekran);
      const pozycje = page.locator(u.pozycja);
      await sprawdz(page, u, "movies", "all", "start");
      await page.locator(u.tryb + "shows").click();
      await sprawdz(page, u, "shows", "all", "pierwsze wejście w Seriale");
      await page.locator(u.tryb + "movies").click();

      // Każda para zakładek: pierwsza w filmach, druga w serialach, powrót do filmów.
      for (const [i, a] of u.zakladki.entries()) {
        for (const [j, b] of u.zakladki.entries()) {
          await pozycje.nth(i).click();
          await sprawdz(page, u, "movies", a, `filmy: ${a}`);
          await page.locator(u.tryb + "shows").click();
          await sprawdz(page, u, "shows", a, `filmy: ${a} > seriale`);
          await pozycje.nth(j).click();
          await sprawdz(page, u, "shows", b, `filmy: ${a} > seriale > ${b}`);
          await page.locator(u.tryb + "movies").click();
          await sprawdz(page, u, "movies", b, `filmy: ${a} > seriale > ${b} > filmy`);
        }
      }
    });
  }

  test("lista seriali odpowiada wybranej zakładce", async ({ page }) => {
    const [telefon] = URZADZENIA;
    await otworz(page, telefon.ekran);
    await page.locator(telefon.pozycja).nth(1).click();
    await page.locator("#m3-mobile-btn-shows").click();
    await expect(page.locator("#m3-library-headline")).toContainText("15 seriali");
    await expect(page.locator("#m3-library-headline")).toContainText("w trakcie oglądania");
    await page.locator(telefon.pozycja).nth(0).click();
    await expect(page.locator("#m3-library-headline")).toContainText("30 seriali");
  });

  test("zmiana zakładki albo trybu zaczyna widok od góry, a odświeżenie danych nie przewija", async ({ page }) => {
    const [telefon] = URZADZENIA;
    await otworz(page, telefon.ekran);
    const przewin = async () => {
      await page.evaluate(() => scrollTo({ top: 700, behavior: "instant" }));
      await expect.poll(() => page.evaluate(() => scrollY)).toBe(700);
    };
    await przewin();
    await page.evaluate(() => window.loadData());
    expect(await page.evaluate(() => scrollY)).toBe(700);
    await page.locator(telefon.pozycja).nth(2).click();
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
    await przewin();
    await page.evaluate(() => window.setMode("shows"));
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  });

  test("dawne adresy zakładek seriali nadal działają", async ({ page }) => {
    const [telefon] = URZADZENIA;
    await otworz(page, telefon.ekran, "/?mode=shows&tab=watchlist_shows");
    await sprawdz(page, telefon, "shows", "watchlist", "adres watchlist_shows");
  });
});
