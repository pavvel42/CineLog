import { test, expect } from "@playwright/test";

// Zakładka „Premiery” pokazywała filmy tylko z listy „Do obejrzenia”, a na niej prawie nic nie jest
// przed premierą (2 filmy wobec 24 seriali). Dochodzą kontynuacje obejrzanych filmów i premiery kinowe.
const dzien = (za) => {
  const d = new Date();
  d.setDate(d.getDate() + za);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const FILMY = [
  { uuid: "m-shrek", title: "Shrek", tmdb_id: 808, status: "watched", rating: 4, release_date: "2001-05-18" },
  { uuid: "m-slaby", title: "Słaby film", tmdb_id: 900, status: "watched", rating: 1, release_date: "2020-01-01" },
  { uuid: "m-lista", title: "Przesunięty", tmdb_id: 901, status: "watchlist", release_date: dzien(-20) },
];
const KOLEKCJE = {
  10: [{ id: 808, title: "Shrek", release_date: "2001-05-18" }, { id: 809, title: "Shrek 5", release_date: dzien(180) }, { id: 810, title: "Shrek 6", release_date: "" }],
  11: [{ id: 900, title: "Słaby film", release_date: "2020-01-01" }, { id: 902, title: "Słaby film 2", release_date: dzien(200) }],
};
const SZCZEGOLY = {
  808: { belongs_to_collection: { id: 10, name: "Shrek - Kolekcja" } },
  900: { belongs_to_collection: { id: 11, name: "Słaba kolekcja" } },
  // Premiera światowa już była, polska dopiero będzie.
  901: { title: "Przesunięty", release_date: dzien(-20), release_dates: { results: [{ iso_3166_1: "PL", release_dates: [{ type: 1, release_date: `${dzien(-30)}T00:00:00.000Z` }, { type: 3, release_date: `${dzien(9)}T00:00:00.000Z` }] }] } },
  950: { title: "Kinowy hit", release_date: dzien(-3), release_dates: { results: [{ iso_3166_1: "PL", release_dates: [{ type: 3, release_date: `${dzien(5)}T00:00:00.000Z` }] }] } },
};
const KINA = [
  { id: 950, title: "Kinowy hit", release_date: dzien(5), poster_path: null },
  { id: 951, title: '<img src=x onerror="window.__xss=1">', release_date: dzien(12), poster_path: null },
  { id: 808, title: "Shrek", release_date: dzien(6), poster_path: null },
  { id: 952, title: "Już po premierze", release_date: dzien(-2), poster_path: null },
];

async function otworz(page, { filmy = FILMY, seriale = [], klucz = true, odmowa = false, wstrzymane = null, szerokosc = 1280 } = {}) {
  const zapytania = [];
  await page.setViewportSize({ width: szerokosc, height: 900 });
  await page.addInitScript(({ baza, klucz }) => {
    if (localStorage.getItem("cinelog_database")) return;
    localStorage.setItem("cinelog_database", JSON.stringify(baza));
    localStorage.setItem("cinelog_active_mode", "client");
    localStorage.setItem("cinelog_user_imported", "true");
    localStorage.setItem("vod-country", "PL");
    if (klucz) localStorage.setItem("cinelog_tmdb_key", "klucz-testowy");
  }, { baza: { updated_at: "2026-12-01T10:00:00.000Z", movies: filmy, shows: seriale }, klucz });
  await page.route("**/api/**", (r) => r.abort());
  await page.route((url) => url.hostname === "api.themoviedb.org", async (route) => {
    const url = new URL(route.request().url());
    zapytania.push(url);
    await wstrzymane;
    if (odmowa) return route.fulfill({ status: 401, json: { status_code: 7 } });
    const [, , rodzaj, id] = url.pathname.split("/");
    if (rodzaj === "discover" && id === "tv") return route.fulfill({ json: { results: [] } });
    if (rodzaj === "discover") return route.fulfill({ json: { results: /2\|3/.test(url.searchParams.get("with_release_type")) ? KINA : [] } });
    if (rodzaj === "collection") return route.fulfill({ json: { id: Number(id), parts: KOLEKCJE[id] || [] } });
    if (rodzaj === "tv") return route.fulfill({ json: { id: Number(id), status: "Returning Series", next_episode_to_air: { air_date: dzien(2), season_number: 1, episode_number: 2, name: "" } } });
    return route.fulfill({ json: { id: Number(id), ...(SZCZEGOLY[id] || {}) } });
  });
  await page.goto("/?mode=movies&tab=upcoming");
  return zapytania;
}

const sekcja = (page, tytul) => page.locator(".m3-upcoming-section").filter({ has: page.locator(".m3-upcoming-section-header", { hasText: tytul }) });
const KINO = "Wkrótce w kinach";
const KONTYNUACJE = "Kontynuacje filmów, które znasz";

test.describe("Filmy w nadchodzących premierach", () => {
  test.use({ serviceWorkers: "block" });

  test("pokazuje premiery kinowe i kontynuacje, bez pozycji z biblioteki i już wydanych", async ({ page }) => {
    const zapytania = await otworz(page, { seriale: [{ uuid: "s-1", title: "Serial", tmdb_id: 5, status: "watching", episodes_watched: [] }] });
    await expect(sekcja(page, KINO).locator(".m3-upcoming-card")).toHaveCount(2);
    await expect(sekcja(page, KINO)).toContainText("Kinowy hit");
    await expect(sekcja(page, KONTYNUACJE).locator(".m3-upcoming-title")).toHaveText(["Shrek 5"]);
    await expect(sekcja(page, KONTYNUACJE)).toContainText("Kontynuacja: Shrek");
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    expect(zapytania.find((u) => u.pathname.includes("discover")).searchParams.get("region")).toBe("PL");

  });

  test("o rodzaju premier decyduje tryb Filmy/Seriale, a jego zmiana zostawia w zakładce", async ({ page }) => {
    await otworz(page, { seriale: [{ uuid: "s-1", title: "Serial z biblioteki", tmdb_id: 5, status: "watching", episodes_watched: [] }] });
    const zakladka = page.locator("#m3-upcoming-container");
    const karty = page.locator(".m3-upcoming-card");
    await expect(sekcja(page, KINO)).toBeVisible();
    await expect(page.locator(".m3-upcoming-hero")).toContainText("Przesunięty");
    await expect(page.locator('.m3-upcoming-card[data-type="tv"]')).toHaveCount(0);
    await expect(zakladka.getByRole("button", { name: /^(Wszystkie|Seriale|Filmy)/ })).toHaveCount(0);
    await expect(page.locator("#m3-upcoming-opis")).toContainText("premiery kinowe");

    await page.locator("#m3-mode-shows").click();
    await expect(zakladka).toBeVisible();
    await expect(karty).toHaveCount(1);
    await expect(page.locator(".m3-upcoming-hero")).toContainText("Serial z biblioteki");
    await expect(page.locator("#m3-upcoming-opis")).toContainText("odcinki");
    await expect(page.locator("#m3-nav-shows .m3-nav-item.active")).toHaveAttribute("data-tab", "upcoming");

    await page.locator("#m3-mode-movies").click();
    await expect(sekcja(page, KINO)).toBeVisible();
    await expect(page.locator('.m3-upcoming-card[data-type="tv"]')).toHaveCount(0);
  });

  test("dopóki filmy się wczytują, zakładka nie twierdzi, że nic nie ma", async ({ page }) => {
    let wypusc;
    await otworz(page, { filmy: [], wstrzymane: new Promise((r) => { wypusc = r; }) });
    const tresc = page.locator("#m3-upcoming-content");
    await expect(tresc).toContainText("Sprawdzam premiery");
    await page.waitForTimeout(700);
    await expect(tresc).toContainText("Sprawdzam premiery");
    wypusc();
    await expect(sekcja(page, KINO)).toBeVisible();
  });

  test("film z listy ma datę premiery w kraju użytkownika, a nie zapisaną przy dodaniu", async ({ page }) => {
    await otworz(page);
    const karta = page.locator(".m3-upcoming-hero");
    await expect(karta).toContainText("Przesunięty");
    await expect(karta.locator(".m3-upcoming-hero-number")).toHaveText("9");
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("cinelog_database")).movies.find((m) => m.uuid === "m-lista").release_date)).toBe(dzien(-20));
  });

  test("odległa premiera z listy nie zajmuje dużej karty, gdy są bliższe filmy", async ({ page }) => {
    await otworz(page, { filmy: [{ uuid: "m-av", title: "Avatar 4", status: "watchlist", release_date: dzien(1000) }] });
    await expect(sekcja(page, KINO)).toBeVisible();
    await expect(page.locator(".m3-upcoming-hero")).toHaveCount(0);
    await expect(sekcja(page, "Później")).toContainText("Avatar 4");
  });

  test("„+” dodaje film na listę i karta przechodzi do premier z biblioteki", async ({ page }) => {
    await otworz(page);
    await sekcja(page, KINO).locator(".m3-upcoming-card", { hasText: "Kinowy hit" }).getByRole("button", { name: /Dodaj .*Kinowy hit/ }).click();
    await expect(sekcja(page, KINO)).not.toContainText("Kinowy hit");
    await expect(page.locator(".m3-upcoming-hero")).toContainText("Kinowy hit");
    await expect(page.locator(".m3-upcoming-hero .m3-upcoming-hero-number")).toHaveText("5");
    const wpis = await page.evaluate(() => JSON.parse(localStorage.getItem("cinelog_database")).movies.find((m) => m.title === "Kinowy hit"));
    expect(wpis).toMatchObject({ tmdb_id: 950, status: "watchlist" });
    await page.reload();
    await expect(page.locator(".m3-upcoming-hero")).toContainText("Kinowy hit");
  });

  test("kliknięcie karty spoza biblioteki otwiera podgląd filmu", async ({ page }) => {
    await otworz(page);
    await sekcja(page, KINO).locator(".m3-upcoming-card", { hasText: "Kinowy hit" }).locator(".m3-upcoming-title").click();
    await expect(page.locator("#m3-preview-title")).toHaveText("Kinowy hit");
    await expect(page.locator("#m3-preview-title")).toBeVisible();
  });

  test("film dodany z podglądu zostaje w premierach, choć światowa premiera już była", async ({ page }) => {
    await otworz(page);
    await sekcja(page, KINO).locator(".m3-upcoming-card", { hasText: "Kinowy hit" }).locator(".m3-upcoming-title").click();
    await expect(page.locator("#m3-preview-title")).toHaveText("Kinowy hit");
    await expect(page.locator("#m3-confirm-status")).toHaveValue("watchlist");
    await page.locator("#m3-confirm-add-form button[type='submit']").click();
    await expect(page.locator(".m3-upcoming-hero")).toContainText("Kinowy hit");
    await expect(page.locator(".m3-upcoming-hero-number")).toHaveText("5");
  });

  test("start na zakładce sprawdza bibliotekę raz, a nie dwa razy", async ({ page }) => {
    const zapytania = await otworz(page);
    await expect(sekcja(page, KONTYNUACJE)).toBeVisible();
    await page.waitForTimeout(500);
    const sciezki = zapytania.map((u) => u.href);
    expect(sciezki.length).toBe(new Set(sciezki).size);
  });

  test("powtórne otwarcie nie pyta TMDb drugi raz o kolekcje i kina", async ({ page }) => {
    const zapytania = await otworz(page);
    await expect(sekcja(page, KONTYNUACJE)).toBeVisible();
    zapytania.length = 0;
    await page.reload();
    await expect(sekcja(page, KONTYNUACJE)).toBeVisible();
    await expect(sekcja(page, KINO)).toBeVisible();
    expect(zapytania.map((u) => u.pathname).filter((p) => /discover|collection|movie\/(808|900)$/.test(p))).toEqual([]);
  });

  test("odrzucony klucz: jedno pytanie o kina i cisza, bez odpytywania całej biblioteki", async ({ page }) => {
    const filmy = Array.from({ length: 40 }, (_, i) => ({ uuid: `m-${i}`, title: `Film ${i}`, tmdb_id: 2000 + i, status: "watched", release_date: "2001-01-01" }));
    const zapytania = await otworz(page, { filmy, odmowa: true });
    await expect(page.locator("#m3-upcoming-content")).toContainText("Jesteś na bieżąco");
    await page.waitForTimeout(800);
    expect(zapytania.length).toBeLessThanOrEqual(1);
  });

  for (const szerokosc of [320, 360, 412]) {
    test(`karty mieszczą się na telefonie, a „+” ma pole dotyku (${szerokosc} px)`, async ({ page }) => {
      await otworz(page, { szerokosc });
      await expect(sekcja(page, KINO)).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      const guzik = await sekcja(page, KINO).getByRole("button").first().boundingBox();
      expect(Math.min(guzik.width, guzik.height)).toBeGreaterThanOrEqual(40);
    });
  }
});
