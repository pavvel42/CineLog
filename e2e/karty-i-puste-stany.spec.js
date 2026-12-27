import { test, expect } from "@playwright/test";

// Karta filmu bez TMDb, nagłówek okna odcinków, zakres statystyk, pusty wynik wyszukiwania
// i nagłówek premier na telefonie.
const ROK = new Date().getFullYear();
const FILMY = [
  { uuid: "m-1", title: "Film z opisem", status: "watched", watch_date: `${ROK}-01-02 12:00:00`, release_date: "2020-01-01", plot: "Opis zapisany w bibliotece.", runtime: 600000 },
  { uuid: "m-2", title: "Film bez opisu", status: "watchlist", follow_date: `${ROK}-01-01 12:00:00`, release_date: "2021-01-01" },
];
const SERIALE = [{
  uuid: "s-1", title: "Serial testowy", status: "watching", tmdb_id: 555, total_seasons: 1, latest_season: 1, season_ep_counts: { 1: 30 },
  episodes_watched: [{ season: 1, episode: 1, created_at: `${ROK}-01-03 10:00:00` }],
}];

async function otworz(page, { klucze = {}, szerokosc = 412, trasy = async () => {} } = {}) {
  await page.setViewportSize({ width: szerokosc, height: 915 });
  await page.addInitScript(({ baza, klucze }) => {
    localStorage.setItem("cinelog_database", JSON.stringify(baza));
    localStorage.setItem("cinelog_active_mode", "client");
    localStorage.setItem("cinelog_user_imported", "true");
    localStorage.setItem("vod-country", "PL");
    for (const [k, v] of Object.entries(klucze)) localStorage.setItem(k, v);
  }, { baza: { updated_at: "2026-12-01T10:00:00.000Z", movies: FILMY, shows: SERIALE }, klucze });
  await page.route(/^https:\/\/(www\.googleapis\.com|api\.themoviedb\.org|www\.omdbapi\.com|api\.tvmaze\.com)\//, (r) => r.abort());
  await page.route("**/api/**", (r) => (r.request().url().includes("themoviedb") ? r.fallback() : r.abort()));
  await trasy(page);
  await page.goto("/");
  await expect(page.locator("#m3-movies-grid .m3-card")).toHaveCount(FILMY.length);
}

const kliknij = (page, id) => page.evaluate((i) => document.getElementById(i).click(), id);
const film = (page, tytul) => page.locator("#m3-movies-grid .m3-card", { hasText: tytul }).first();

test.describe("Karty i puste stany", () => {
  test.use({ serviceWorkers: "block" });

  test("karta filmu bez TMDb kończy wczytywanie", async ({ page }) => {
    const bledy = [];
    page.on("console", (m) => { if (/ReferenceError|is not defined/.test(m.text())) bledy.push(m.text()); });
    await otworz(page);
    await film(page, "Film z opisem").click();
    await expect(page.locator("#m3-detail-plot")).toHaveText("Opis zapisany w bibliotece.");
    await kliknij(page, "m3-sheet-detail-close");
    await film(page, "Film bez opisu").click();
    await expect(page.locator("#m3-detail-plot")).toHaveText("Brak szczegółowego opisu.");
    expect(bledy).toEqual([]);
  });

  test("gdy TMDb milczy, opis filmu przychodzi z OMDb", async ({ page }) => {
    await otworz(page, {
      klucze: { cinelog_tmdb_key: "atrapa", cinelog_omdb_key: "atrapa12" },
      trasy: (p) => p.route(/omdbapi\.com/, (r) => r.fulfill({ json: { Response: "True", Plot: "Opis z OMDb.", Genre: "Drama", Year: "2021", Runtime: "101 min", imdbRating: "7.1" } })),
    });
    await film(page, "Film bez opisu").click();
    await expect(page.locator("#m3-detail-plot")).toHaveText("Opis z OMDb.");
  });

  for (const szerokosc of [412, 1280]) {
    test(`nagłówek okna odcinków przylega do krawędzi przy przewijaniu (${szerokosc} px)`, async ({ page }) => {
      await otworz(page, { szerokosc });
      await kliknij(page, "m3-mode-shows");
      await page.locator("#m3-shows-grid .m3-card").first().click();
      await expect(page.locator("#m3-episodes-list .m3-ep-item").first()).toBeVisible();
      await expect.poll(() => page.evaluate(() => {
        const okno = document.querySelector("#m3-sheet-episodes .m3-sheet-content");
        okno.scrollTop = 300;
        const naglowek = okno.querySelector(".m3-sheet-title-row").getBoundingClientRect();
        return okno.scrollTop > 100 ? Math.round(naglowek.top - okno.getBoundingClientRect().top) : "brak przewijania";
      })).toBe(0);
    });
  }

  test("wyzwanie filmowe i odznaki reżyserów znikają w zakresie seriali", async ({ page }) => {
    await otworz(page);
    await kliknij(page, "m3-btn-open-analytics");
    const wyzwanie = page.locator("#m3-analytics-yearly-goal-box");
    const rezyserzy = page.locator("#m3-analytics-directors-section");
    await expect(wyzwanie).toContainText("Wyzwanie Filmowe");
    await expect(rezyserzy).toBeVisible();
    await kliknij(page, "m3-analytics-mode-shows");
    await expect(wyzwanie).toBeHidden();
    await expect(rezyserzy).toBeHidden();
    await kliknij(page, "m3-analytics-mode-all");
    await expect(wyzwanie).toBeVisible();
    await expect(rezyserzy).toBeVisible();
  });

  test("czas seansów mieści się w jednym wierszu", async ({ page }) => {
    await otworz(page);
    await kliknij(page, "m3-btn-open-analytics");
    const czas = page.locator("#m3-analytics-time-count");
    await expect(czas).toHaveText("416d 16h");
    expect(await czas.evaluate((e) => {
      const zakres = document.createRange();
      zakres.selectNodeContents(e);
      return { wiersze: new Set([...zakres.getClientRects()].map((r) => Math.round(r.top))).size, ucina: e.scrollWidth > e.clientWidth + 1 };
    })).toEqual({ wiersze: 1, ucina: false });
  });

  test("brak wyników: czyszczenie wyszukiwania i dodanie szukanego tytułu", async ({ page }) => {
    await otworz(page);
    await page.locator("#m3-search-input").fill('Nieznany <b>"tytuł"</b>');
    const pusty = page.locator("#m3-movies-grid .m3-empty-state");
    await expect(pusty).toContainText('Nieznany <b>"tytuł"</b>');
    await pusty.locator("[data-action='dodaj-szukany']").click();
    await expect(page.locator("#m3-sheet-add")).toHaveClass(/active/);
    await expect(page.locator("#m3-search-preview-input")).toHaveValue('Nieznany <b>"tytuł"</b>');
    await kliknij(page, "m3-sheet-close");
    await pusty.locator("[data-action='wyczysc-filtry']").click();
    await expect(page.locator("#m3-movies-grid .m3-card")).toHaveCount(FILMY.length);
    await expect(page.locator("#m3-search-input")).toHaveValue("");
    await expect(page.locator("#m3-search-clear")).toBeHidden();
  });

  for (const szerokosc of [320, 412, 1280]) {
    test(`brak wyników: przyciski i teksty mają odstępy (${szerokosc} px)`, async ({ page }) => {
      await otworz(page);
      await page.setViewportSize({ width: szerokosc, height: 900 });
      await page.locator("#m3-search-input").fill("hobbit");
      const pusty = page.locator("#m3-movies-grid .m3-empty-state");
      await expect(pusty).toBeVisible();
      const o = await pusty.evaluate((e) => {
        const r = (s) => e.querySelector(s).getBoundingClientRect();
        const [a, b] = [...e.querySelectorAll("button")].map((x) => x.getBoundingClientRect());
        return {
          przyciski: a.top === b.top ? b.left - a.right : b.top - a.bottom,
          naglowekOpis: r("p").top - r("h3").bottom,
          opisPrzyciski: a.top - r("p").bottom,
          nadmiar: e.scrollWidth - e.clientWidth,
        };
      });
      expect(o.przyciski).toBeGreaterThanOrEqual(12);
      expect(o.naglowekOpis).toBeGreaterThanOrEqual(12);
      expect(o.opisPrzyciski).toBeGreaterThanOrEqual(24);
      expect(o.nadmiar).toBeLessThanOrEqual(0);
    });
  }

  test("brak wyników przy serialach działa tak samo", async ({ page }) => {
    await otworz(page);
    await kliknij(page, "m3-mode-shows");
    await expect(page.locator("#m3-shows-grid .m3-card")).toHaveCount(1);
    await page.locator("#m3-search-input").fill("zzzz");
    await page.locator("#m3-shows-grid .m3-empty-state [data-action='wyczysc-filtry']").click();
    await expect(page.locator("#m3-shows-grid .m3-card")).toHaveCount(1);
  });

  test("średnia ocena bez żadnej oceny to „—”, a nie najniższa nota", async ({ page }) => {
    await otworz(page, { szerokosc: 1280 });
    const srednia = page.locator("#m3-stat-avg");
    await expect(srednia).toHaveText("—");
    await kliknij(page, "m3-btn-open-analytics");
    for (const zakres of ["movies", "shows", "all"]) {
      await kliknij(page, `m3-analytics-mode-${zakres}`);
      await expect(page.locator("#m3-analytics-avg-rating")).toHaveText("—");
    }
    await page.keyboard.press("Escape");
    await expect(page.locator("#m3-sheet-analytics")).not.toHaveClass(/active/);
    await kliknij(page, "m3-mode-shows");
    await expect(page.locator("#m3-stats-heading")).toHaveText("Podsumowanie Seriali");
    await expect(srednia).toHaveText("—");
    await kliknij(page, "m3-mode-movies");
    await film(page, "Film z opisem").locator(".m3-star").nth(3).click();
    await expect(srednia).toHaveText("4,0★");
  });

  for (const szerokosc of [320, 360]) {
    test(`górny pasek mieści się na ekranie ${szerokosc} px`, async ({ page }) => {
      await otworz(page, { szerokosc });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      const uciete = await page.locator(".m3-mobile-actions button").evaluateAll((e) => e.filter((x) => x.scrollWidth > x.clientWidth || x.getBoundingClientRect().right > innerWidth).map((x) => x.id));
      expect(uciete).toEqual([]);
    });
  }

  test("nagłówek premier na telefonie nie zajmuje ekranu", async ({ page }) => {
    await otworz(page);
    await page.evaluate(() => window.switchTab("upcoming"));
    const naglowek = page.locator(".m3-upcoming-header-card");
    await expect(naglowek).toBeVisible();
    expect((await naglowek.boundingBox()).height).toBeLessThanOrEqual(150);
    for (const id of ["m3-upcoming-export-ics-btn", "m3-upcoming-refresh-btn"]) await expect(page.locator(`#${id}`)).toHaveAccessibleName(/.+/);
  });
});
