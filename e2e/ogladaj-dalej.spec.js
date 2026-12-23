import { test, expect } from "@playwright/test";

// „Oglądaj dalej”: następny WYEMITOWANY odcinek seriali w trakcie, z odhaczaniem bez otwierania okna.
const GROZNY = 'Nowszy <img src=x onerror="window.__xss=1">';
const wpisy = (dzien, ...pary) => pary.map(([season, episode]) => ({ episode_id: `${season}-${episode}`, season, episode, created_at: `2026-${dzien} 10:00:00` }));
const serial = (nr, title, episodes_watched, reszta = {}) => {
  const [s, e] = episodes_watched.length ? [episodes_watched.at(-1).season, episodes_watched.at(-1).episode] : [0, 0];
  return { uuid: `s-${nr}`, tmdb_id: nr, title, status: "watching", latest_season: s, latest_episode: e, watched_count: episodes_watched.length, episodes_watched, ...reszta };
};
const SERIALE = [
  serial(101, "Starszy", wpisy("01-05", [1, 1], [1, 2])),
  serial(102, GROZNY, wpisy("03-05", [1, 1], [2, 1])),
  serial(103, "Na bieżąco", wpisy("04-01", [1, 1], [1, 2])),
  serial(104, "Czeka na emisję", wpisy("04-02", [1, 1], [1, 2])),
  serial(105, "Inna numeracja", wpisy("04-03", [1, 1], [1, 9])),
  serial(106, "Ukończony", wpisy("04-04", [1, 1]), { status: "watched" }),
  serial(107, "Bez identyfikatora", wpisy("04-05", [1, 1]), { tmdb_id: null }),
];
const tmdb = (sezony, ostatni) => ({
  seasons: [{ season_number: 0, episode_count: 5 }, ...sezony.map((episode_count, i) => ({ season_number: i + 1, episode_count }))],
  last_episode_to_air: { season_number: ostatni[0], episode_number: ostatni[1] },
  backdrop_path: "/tlo.jpg",
});
const TMDB = {
  101: tmdb([2, 6], [2, 6]),
  102: tmdb([1, 4], [2, 3]),
  103: tmdb([2], [1, 2]),
  104: tmdb([2, 8], [1, 2]),
  105: tmdb([8, 8], [2, 8]),
  106: tmdb([5], [1, 5]),
};

async function otworz(page, { szerokosc = 412, klucz = true, api = (r) => r.abort() } = {}) {
  const zapytania = [];
  await page.setViewportSize({ width: szerokosc, height: 915 });
  await page.addInitScript(({ shows, klucz }) => {
    if (!localStorage.getItem("cinelog_database")) {
      localStorage.setItem("cinelog_database", JSON.stringify({ updated_at: "2026-12-01T10:00:00.000Z", movies: [{ uuid: "m-1", title: "Film", status: "watched" }], shows }));
    }
    localStorage.setItem("cinelog_active_mode", "client");
    localStorage.setItem("cinelog_user_imported", "true");
    localStorage.setItem("vod-country", "PL");
    if (klucz) localStorage.setItem("cinelog_tmdb_key", "klucz-testowy");
  }, { shows: SERIALE, klucz });
  await page.route(/^https:\/\/(?!fonts\.)/, (r) => r.abort());
  await page.route("**/api/**", (r) => (new URL(r.request().url()).hostname === "127.0.0.1" || r.request().url().includes("localhost") ? api(r) : r.fallback()));
  await page.route(/^https:\/\/api\.themoviedb\.org\/3\/tv\/\d+\?/, (r) => {
    const id = new URL(r.request().url()).pathname.split("/").pop();
    zapytania.push(id);
    return r.fulfill({ json: TMDB[id] || {} });
  });
  await page.goto("/");
  await expect(page.locator("#m3-movies-grid .m3-card")).toHaveCount(1);
  return zapytania;
}

const kliknij = (page, id) => page.evaluate((i) => document.getElementById(i).click(), id);
const baza = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("cinelog_database")));
const karty = (page) => page.locator("#m3-continue-section .m3-continue-card");

test.describe("Oglądaj dalej", () => {
  test.use({ serviceWorkers: "block" });

  test("pokazuje następny wyemitowany odcinek, od ostatnio oglądanego serialu", async ({ page }) => {
    await otworz(page);
    await expect(page.locator("#m3-continue-section")).toBeHidden();
    await kliknij(page, "m3-mode-shows");
    await expect(karty(page)).toHaveCount(2);
    await expect(karty(page).nth(0)).toContainText(GROZNY);
    await expect(karty(page).nth(0)).toContainText("Sezon 2, odcinek 2");
    await expect(karty(page).nth(0).locator(".m3-wavy-progress")).toHaveAttribute("aria-valuenow", "25");
    await expect(karty(page).nth(1)).toContainText("Starszy");
    await expect(karty(page).nth(1)).toContainText("Sezon 2, odcinek 1");
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();
  });

  test("samo wyświetlenie nie zmienia biblioteki, a dane z TMDb są pamiętane", async ({ page }) => {
    const zapytania = await otworz(page);
    const przed = await baza(page);
    await kliknij(page, "m3-mode-shows");
    await expect(karty(page)).toHaveCount(2);
    expect(await baza(page)).toEqual(przed);
    expect([...zapytania].sort()).toEqual(["101", "102", "103", "104", "105"]);

    await page.reload(); // aplikacja pamięta, że otwarte były seriale
    await expect(karty(page)).toHaveCount(2);
    expect(zapytania).toHaveLength(5);
  });

  test("odhaczenie zapisuje odcinek i pokazuje kolejny, a „Cofnij” to odwraca", async ({ page }) => {
    await otworz(page);
    await kliknij(page, "m3-mode-shows");
    await karty(page).nth(1).getByRole("button", { name: /obejrzany/i }).click();
    // Serial właśnie oglądany przeskakuje na początek.
    await expect(karty(page).nth(0)).toContainText("Sezon 2, odcinek 2");
    await expect(karty(page).nth(0)).toContainText("Starszy");
    const odcinki = async () => (await baza(page)).shows.find((s) => s.uuid === "s-101").episodes_watched.map((e) => `${e.season}x${e.episode}`);
    await expect.poll(odcinki).toEqual(["1x1", "1x2", "2x1"]);

    await page.locator("#m3-toast-notification").getByRole("button", { name: "Cofnij" }).click();
    await expect.poll(odcinki).toEqual(["1x1", "1x2"]);
    await expect(karty(page).nth(1)).toContainText("Sezon 2, odcinek 1");
  });

  test("po ostatnim wyemitowanym odcinku serial znika z listy", async ({ page }) => {
    await otworz(page);
    await kliknij(page, "m3-mode-shows");
    for (const nr of [2, 3]) {
      await expect(karty(page).nth(0)).toContainText(`Sezon 2, odcinek ${nr}`);
      await karty(page).nth(0).getByRole("button", { name: /obejrzany/i }).click();
    }
    await expect(karty(page)).toHaveCount(1);
    await expect(karty(page)).toContainText("Starszy");
  });

  test("karta otwiera okno odcinków", async ({ page }) => {
    await otworz(page);
    await kliknij(page, "m3-mode-shows");
    await karty(page).nth(1).getByRole("button", { name: "Starszy", exact: true }).click();
    await expect(page.locator("#m3-sheet-episodes")).toHaveClass(/active/);
    await expect(page.locator("#m3-ep-show-title")).toHaveText("Starszy");
  });

  test("sekcja jest tylko na pełnej liście seriali i w „Oglądane”", async ({ page }) => {
    await otworz(page);
    const sekcja = page.locator("#m3-continue-section");
    await kliknij(page, "m3-mode-shows");
    await expect(sekcja).toBeVisible();
    await page.locator("#m3-search-input").fill("Starszy");
    await expect(sekcja).toBeHidden();
    await page.locator("#m3-search-input").fill("");
    await expect(sekcja).toBeVisible();
    for (const [zakladka, widac] of [["watchlist", false], ["watching", true], ["upcoming", false], ["all", true]]) {
      await page.evaluate((z) => window.switchTab(z), zakladka);
      await (widac ? expect(sekcja).toBeVisible() : expect(sekcja).toBeHidden());
    }
    await kliknij(page, "m3-mode-movies");
    await expect(sekcja).toBeHidden();
  });

  test("bez klucza i bez serwera nie ma pustej sekcji", async ({ page }) => {
    await otworz(page, { klucz: false });
    await kliknij(page, "m3-mode-shows");
    await expect(page.locator("#m3-shows-grid .m3-card")).toHaveCount(SERIALE.length);
    await page.waitForTimeout(500);
    await expect(page.locator("#m3-continue-section")).toBeHidden();
  });

  test("bez klucza w przeglądarce dane daje serwer", async ({ page }) => {
    const api = (r) => {
      const url = new URL(r.request().url());
      if (url.pathname !== "/api/search_detail") return r.continue();
      const d = TMDB[url.searchParams.get("tmdb_id")];
      return r.fulfill({ json: {
        tmdb_id: Number(url.searchParams.get("tmdb_id")), backdrop_url: null,
        season_ep_counts: Object.fromEntries(d.seasons.slice(1).map((s) => [s.season_number, s.episode_count])),
        last_aired: { season: d.last_episode_to_air.season_number, episode: d.last_episode_to_air.episode_number },
      } });
    };
    await otworz(page, { klucz: false, api });
    await kliknij(page, "m3-mode-shows");
    await expect(karty(page)).toHaveCount(2);
    await expect(karty(page).nth(0)).toContainText("Sezon 2, odcinek 2");
  });

  for (const szerokosc of [360, 1440]) {
    test(`mieści się na ekranie, a cele dotyku mają 48 px (${szerokosc} px)`, async ({ page }) => {
      await otworz(page, { szerokosc });
      await kliknij(page, "m3-mode-shows");
      await expect(karty(page)).toHaveCount(2);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      const cel = await karty(page).nth(0).getByRole("button", { name: /obejrzany/i }).boundingBox();
      expect(Math.min(cel.width, cel.height)).toBeGreaterThanOrEqual(48);
    });
  }

  for (const motyw of ["dark", "light"]) {
    test(`tor paska postępu odcina się od karty co najmniej 3:1 (${motyw})`, async ({ page }) => {
      await page.addInitScript((m) => localStorage.setItem("cinelog_theme_mode", m), motyw);
      await otworz(page);
      await expect(page.locator("html")).toHaveAttribute("data-theme", motyw);
      await kliknij(page, "m3-mode-shows");
      await expect(karty(page)).toHaveCount(2);
      const kontrast = await karty(page).nth(1).evaluate((karta) => {
        const jasnosc = (e) => {
          const [r, g, b] = getComputedStyle(e).backgroundColor.match(/[\d.]+/g).map(Number)
            .map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const [a, b] = [jasnosc(karta), jasnosc(karta.querySelector(".m3-wavy-progress-track"))].sort((x, y) => y - x);
        return (a + 0.05) / (b + 0.05);
      });
      expect(kontrast).toBeGreaterThanOrEqual(3);
    });
  }

  test("strzałki przewijają karuzelę i gasną na jej końcach", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await otworz(page, { szerokosc: 412 });
    await kliknij(page, "m3-mode-shows");
    await expect(karty(page)).toHaveCount(2);
    const sekcja = page.locator("#m3-continue-section");
    const [wstecz, dalej] = ["Przewiń wstecz", "Przewiń dalej"].map((name) => sekcja.getByRole("button", { name }));
    await expect(wstecz).toBeDisabled();
    await dalej.click();
    await expect.poll(() => page.locator("#m3-continue-track").evaluate((t) => t.scrollLeft)).toBeGreaterThan(0);
    await expect(dalej).toBeDisabled();
    await wstecz.click();
    await expect.poll(() => page.locator("#m3-continue-track").evaluate((t) => t.scrollLeft)).toBe(0);
  });

  test("bez czego przewijać strzałek nie ma", async ({ page }) => {
    await otworz(page, { szerokosc: 1440 });
    await kliknij(page, "m3-mode-shows");
    await expect(karty(page)).toHaveCount(2);
    await expect(page.locator("#m3-continue-section .m3-carousel-arrows")).toHaveCount(1);
    await expect(page.locator("#m3-continue-section .m3-carousel-arrows")).toBeHidden();
  });
});
