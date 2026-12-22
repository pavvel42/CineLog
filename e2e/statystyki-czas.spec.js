import { test, expect } from "@playwright/test";

// Czas oglądania seriali liczył 45 min na każdy odcinek, także gdy odcinek miał zapisany czas.
// Import z TVTime zapisuje go w SEKUNDACH (np. 1320 = 22 min), a serial (TMDb) w minutach.
const BIBLIOTEKA = {
  updated_at: "2026-12-01T10:00:00.000Z",
  movies: [
    { uuid: "m-1", title: "Film z czasem", status: "watched", watch_date: "2026-01-01 12:00:00", release_date: "2020-01-01", runtime: 120, genre: "Dramat" },
    { uuid: "m-2", title: "Film bez czasu", status: "watched", watch_date: "2026-01-02 12:00:00", release_date: "2021-01-01" },
  ],
  shows: [
    { uuid: "s-1", title: "Sekundy", status: "watching", updated_at: "2026-01-01 10:00:00", runtime: 60,
      episodes_watched: [{ season: 1, episode: 1, runtime: 1320 }, { season: 1, episode: 2, runtime: 1320 }] },
    { uuid: "s-2", title: "Minuty serialu", status: "watching", updated_at: "2026-01-02 10:00:00", runtime: 50,
      episodes_watched: [{ season: 1, episode: 1 }] },
    { uuid: "s-3", title: "Bez danych", status: "watching", updated_at: "2026-01-03 10:00:00",
      episodes_watched: [{ season: 1, episode: 1 }] },
  ],
};

test.describe("Statystyki: czas oglądania", () => {
  test.use({ serviceWorkers: "block" });

  test("czas odcinka bierze się z odcinka (sekundy), potem z serialu, na końcu 45 min", async ({ page }) => {
    await page.addInitScript((zawartosc) => {
      localStorage.setItem("cinelog_database", JSON.stringify(zawartosc));
      localStorage.setItem("cinelog_active_mode", "client");
      localStorage.setItem("cinelog_user_imported", "true");
    }, BIBLIOTEKA);
    await page.route("https://www.googleapis.com/**", (r) => r.abort());
    await page.route("**/api/**", (r) => r.abort());
    await page.goto("/");
    await expect(page.locator("#m3-movies-grid .m3-card")).toHaveCount(2);

    // filmy: 120 + 105 (brak danych) = 225 min
    await expect(page.locator("#m3-stat-time")).toHaveText("3h 45m");
    // seriale: 22 + 22 + 50 + 45 = 139 min
    await page.evaluate(() => document.getElementById("m3-mode-shows").click());
    await expect(page.locator("#m3-stat-time")).toHaveText("2h 19m");

    await page.evaluate(() => document.getElementById("m3-btn-open-analytics").click());
    await page.evaluate(() => document.getElementById("m3-analytics-mode-shows").click());
    await expect(page.locator("#m3-analytics-time-count")).toHaveText("2h 19m");
    await page.evaluate(() => document.getElementById("m3-analytics-mode-all").click());
    await expect(page.locator("#m3-analytics-time-count")).toHaveText("6h 4m");
  });
});
