import { test, expect } from "@playwright/test";

// Wykres aktywności doliczał filmy z listy do obejrzenia pod rokiem premiery (stąd rok 1979
// i lata z przyszłości), a oś pomijała lata bez seansów.
const ROK = new Date().getFullYear();
const BIBLIOTEKA = {
  updated_at: "2026-12-01T10:00:00.000Z",
  movies: [
    { uuid: "m-1", title: "Obejrzany dawno", status: "watched", watch_date: `${ROK - 3}-05-01 12:00:00`, release_date: "1994-01-01", genre: "Dramat" },
    { uuid: "m-2", title: "Obejrzany teraz", status: "watched", watch_date: `${ROK}-01-02 12:00:00`, release_date: "2021-01-01", genre: "Sci-Fi, film TV" },
    { uuid: "m-3", title: "Klasyk z listy", status: "watchlist", release_date: "1979-01-01" },
    { uuid: "m-4", title: "Zapowiedź z listy", status: "watchlist", release_date: `${ROK + 1}-01-01` },
    { uuid: "m-5", title: "Obejrzany bez daty", status: "watched", release_date: "1985-01-01" },
  ],
  shows: [
    { uuid: "s-1", title: "Serial", status: "watching", genre: "Sci-Fi & Fantasy, War & Politics", episodes_watched: [{ season: 1, episode: 1, created_at: `${ROK - 1}-03-01 10:00:00` }] },
    { uuid: "s-2", title: "Serial z listy", status: "watchlist", year: "1983", genre: "Akcja i Przygoda", episodes_watched: [] },
  ],
};

async function otworzStatystyki(page, zakres, dodatki = {}) {
  await page.addInitScript(({ baza, dodatki }) => {
    localStorage.setItem("cinelog_database", JSON.stringify(baza));
    localStorage.setItem("cinelog_active_mode", "client");
    localStorage.setItem("cinelog_user_imported", "true");
    for (const [k, v] of Object.entries(dodatki)) localStorage.setItem(k, v);
  }, { baza: BIBLIOTEKA, dodatki });
  await page.route("https://www.googleapis.com/**", (r) => r.abort());
  await page.route("**/api/**", (r) => r.abort());
  await page.goto("/");
  await expect(page.locator("#m3-movies-grid .m3-card")).toHaveCount(5);
  await page.evaluate(() => document.getElementById("m3-btn-open-analytics").click());
  await page.evaluate((z) => document.getElementById(`m3-analytics-mode-${z}`).click(), zakres);
}

const wykres = (page, id) => page.evaluate((i) => {
  const c = window.Chart.getChart(document.getElementById(i));
  return Object.fromEntries(c.data.labels.map((l, n) => [l, c.data.datasets[0].data[n]]));
}, id);

test.describe("Statystyki: wykresy", () => {
  test.use({ serviceWorkers: "block" });

  test("aktywność liczy tylko seanse, a oś ma każdy rok", async ({ page }) => {
    await otworzStatystyki(page, "movies");
    await expect.poll(() => wykres(page, "m3YearlyChart")).toEqual({ [ROK - 3]: 1, [ROK - 2]: 0, [ROK - 1]: 0, [ROK]: 1 });
    await page.evaluate(() => document.getElementById("m3-analytics-mode-all").click());
    await expect.poll(() => wykres(page, "m3YearlyChart")).toEqual({ [ROK - 3]: 1, [ROK - 2]: 0, [ROK - 1]: 1, [ROK]: 1 });
    await page.evaluate(() => document.getElementById("m3-analytics-mode-shows").click());
    await expect.poll(() => wykres(page, "m3YearlyChart")).toEqual({ [ROK - 1]: 1, [ROK]: 0 });
  });

  test("gatunki seriali i filmów mają wspólne polskie nazwy", async ({ page }) => {
    await otworzStatystyki(page, "all");
    await expect.poll(async () => (await wykres(page, "m3GenresChart"))["Sci-Fi"]).toBe(2);
    const nazwy = Object.keys(await wykres(page, "m3GenresChart"));
    for (const zla of ["Sci-Fi & Fantasy", "War & Politics", "Akcja i Przygoda", "film TV"]) expect(nazwy).not.toContain(zla);
  });

  for (const [cel, tekst] of [[2, "Pozostał 1 film"], [4, "Pozostały 3 filmy"], [13, "Pozostało 12 filmów"], [23, "Pozostały 22 filmy"]]) {
    test(`odmiana przy celu ${cel}`, async ({ page }) => {
      await otworzStatystyki(page, "movies", { cinelog_yearly_goal: String(cel) });
      await expect(page.locator("#m3-analytics-yearly-goal-box")).toContainText(tekst);
    });
  }
});
