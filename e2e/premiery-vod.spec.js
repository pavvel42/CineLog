import { test, expect } from "@playwright/test";

// TMDb ma mało polskich dat cyfrowych, więc „Filmy wkrótce na VOD” uzupełniają oryginały serwisów,
// które mają tę samą datę w wielu krajach. Film z polską datą kinową nie może tam trafić.
const dzien = (za) => {
  const d = new Date();
  d.setDate(d.getDate() + za);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const kraj = (kod, ...daty) => ({ iso_3166_1: kod, release_dates: daty.map(([type, za, note = ""]) => ({ type, note, release_date: `${dzien(za)}T00:00:00.000Z` })) });
const wKrajach = (kody, ...daty) => kody.map((k) => kraj(k, ...daty));
const film = (id, title, za, wydania, serwisy = []) => ({
  id, title, original_title: title, original_language: "en", release_date: dzien(za), poster_path: null,
  release_dates: { results: wydania },
  "watch/providers": { results: { PL: { flatrate: serwisy.map(([provider_id, provider_name]) => ({ provider_id, provider_name })) } } },
});
const FILMY = [
  film(1, "Polska data", -40, [kraj("PL", [3, -40], [4, 6, "HBO Max"])]),
  film(2, "Oryginał Netflixa", 15, wKrajach(["US", "GB", "DE", "BR"], [4, 15, "Netflix"])),
  film(3, "U nas w kinach", 10, [kraj("PL", [3, 10]), ...wKrajach(["US", "GB", "BR"], [4, 10, "Netflix"])]),
  film(4, "Tylko Ameryka", -60, [kraj("US", [4, 12, "Prime Video"])]),
  film(5, "Bez abonamentu", 20, wKrajach(["US", "GB", "DE"], [4, 20, "Apple TV"])),
  film(6, '<img src=x onerror="window.__xss=1">', 25, wKrajach(["US", "GB", "DE"], [4, 25, "\tPrime Video"])),
  film(7, "Już w bibliotece", 9, [kraj("PL", [4, 9, "Netflix"])]),
  film(20, "Świeżak", -30, [kraj("PL", [4, -3, "Netflix"])], [[8, "Netflix"]]),
  film(21, "Dzisiejszy", 0, [], [[119, "Amazon Prime Video"]]),
  { ...film(22, "ఆకాశం", -5, [], [[8, "Netflix"]]), original_language: "te" },
  film(30, "Z listy", -50, [kraj("PL", [3, -50], [4, 4, "Netflix"])]),
];
const WKROTCE = [1, 2, 3, 4, 5, 6, 7];
const NOWE = [20, 21, 22];
const skrot = ({ id, title, original_title, original_language, release_date, poster_path }) => ({ id, title, original_title, original_language, release_date, poster_path });

async function otworz(page, { filmy = [{ uuid: "m-7", title: "Już w bibliotece", tmdb_id: 7, status: "watched", release_date: dzien(9) }], platformy = ["Netflix", "HBO Max", "Amazon Prime Video"], szerokosc = 1280 } = {}) {
  const zapytania = [];
  await page.setViewportSize({ width: szerokosc, height: 900 });
  await page.addInitScript(({ filmy, platformy }) => {
    if (localStorage.getItem("cinelog_database")) return;
    localStorage.setItem("cinelog_database", JSON.stringify({ updated_at: "2026-12-01T10:00:00.000Z", movies: filmy, shows: [] }));
    localStorage.setItem("cinelog_active_mode", "client");
    localStorage.setItem("cinelog_user_imported", "true");
    localStorage.setItem("vod-country", "PL");
    localStorage.setItem("vod-subscriptions", JSON.stringify(platformy));
    localStorage.setItem("cinelog_tmdb_key", "klucz-testowy");
  }, { filmy, platformy });
  await page.route("**/api/**", (r) => r.abort());
  await page.route((url) => url.hostname === "api.themoviedb.org", (route) => {
    const url = new URL(route.request().url());
    zapytania.push(url);
    const [, , rodzaj, id] = url.pathname.split("/");
    if (rodzaj === "discover" && id === "tv") return route.fulfill({ json: { results: [] } });
    if (rodzaj === "discover") {
      const ktore = url.searchParams.get("with_release_type") === "4" ? WKROTCE : url.searchParams.get("with_watch_providers") ? NOWE : [];
      return route.fulfill({ json: { results: FILMY.filter((f) => ktore.includes(f.id)).map(skrot) } });
    }
    return route.fulfill({ json: FILMY.find((f) => f.id === Number(id)) || { id: Number(id) } });
  });
  await page.goto("/?mode=movies&tab=upcoming");
  return zapytania;
}

const sekcja = (page, tytul) => page.locator(".m3-upcoming-section").filter({ has: page.locator(".m3-upcoming-section-header", { hasText: tytul }) });
const karta = (page, tytul) => page.locator(".m3-upcoming-card", { hasText: tytul });
const WKROTCE_VOD = "Filmy wkrótce na VOD";
const NOWE_VOD = "Nowe filmy na Twoich platformach";

test.describe("Premiery filmów na VOD", () => {
  test.use({ serviceWorkers: "block" });

  test("„Filmy wkrótce na VOD”: polska data albo wspólna data oryginału, bez filmów kinowych i cudzych platform", async ({ page }) => {
    await otworz(page);
    await expect(sekcja(page, WKROTCE_VOD).locator(".m3-upcoming-title")).toHaveText(["Polska data", "Oryginał Netflixa", '<img src=x onerror="window.__xss=1">']);
    await expect(karta(page, "Polska data").locator(".m3-upcoming-subtitle")).toHaveText("HBO Max");
    await expect(karta(page, "Polska data")).toContainText("Za 6 dni");
    await expect(karta(page, "Oryginał Netflixa").locator(".m3-upcoming-subtitle")).toHaveText("Netflix • data światowa");
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();
  });

  test("„Nowe filmy na Twoich platformach”: najnowsze najpierw, z nazwą serwisu i bez ujemnego odliczania", async ({ page }) => {
    const zapytania = await otworz(page);
    await expect(sekcja(page, NOWE_VOD).locator(".m3-upcoming-title")).toHaveText(["Dzisiejszy", "Świeżak"]);
    await expect(karta(page, "Świeżak").locator(".m3-upcoming-subtitle")).toHaveText("Netflix");
    await expect(karta(page, "Świeżak").locator(".m3-countdown-badge")).toContainText("3 dni temu");
    await expect(karta(page, "Dzisiejszy").locator(".m3-upcoming-subtitle")).toHaveText("Prime Video");
    const q = zapytania.find((u) => u.searchParams.get("with_watch_providers")).searchParams;
    expect(q.get("watch_region")).toBe("PL");
    expect(q.get("with_watch_providers").split("|")).toEqual(expect.arrayContaining(["8", "119"]));
    expect(q.get("with_watch_providers").split("|")).not.toContain("337");
    await expect(page.locator('.m3-upcoming-card[data-type="movie"]')).toHaveCount(5);
  });

  test("film z listy po premierze kinowej pokazuje datę VOD", async ({ page }) => {
    await otworz(page, { filmy: [{ uuid: "m-30", title: "Z listy", tmdb_id: 30, status: "watchlist", release_date: dzien(-50) }] });
    const duza = page.locator(".m3-upcoming-hero");
    await expect(duza).toContainText("Z listy");
    await expect(duza.locator(".m3-upcoming-hero-number")).toHaveText("4");
    await expect(duza.locator(".m3-upcoming-subtitle")).toHaveText("Netflix");
  });

  test("„+” przenosi film z VOD do premier z biblioteki z tą samą datą", async ({ page }) => {
    await otworz(page);
    await karta(page, "Oryginał Netflixa").getByRole("button", { name: /Dodaj/ }).click();
    await expect(sekcja(page, WKROTCE_VOD)).not.toContainText("Oryginał Netflixa");
    await expect(page.locator(".m3-upcoming-hero .m3-upcoming-hero-number")).toHaveText("15");
  });

  test("zmiana platform w ustawieniach od razu zmienia obie sekcje", async ({ page }) => {
    await otworz(page, { platformy: ["Netflix"] });
    await expect(sekcja(page, WKROTCE_VOD)).toContainText("Oryginał Netflixa");
    await expect(sekcja(page, WKROTCE_VOD)).not.toContainText("Bez abonamentu");
    await expect(sekcja(page, NOWE_VOD).locator(".m3-upcoming-title")).toHaveText(["Świeżak"]);
    await page.evaluate(() => document.getElementById("m3-btn-open-vod-settings").click());
    await page.locator(".m3-vod-check-item", { hasText: "Netflix" }).click();
    await page.locator(".m3-vod-check-item", { hasText: "Apple TV+" }).click();
    await page.locator("#m3-btn-save-vod-settings").click();
    await expect(sekcja(page, WKROTCE_VOD)).toContainText("Bez abonamentu");
    await expect(sekcja(page, WKROTCE_VOD)).not.toContainText("Oryginał Netflixa");
    await expect(sekcja(page, NOWE_VOD)).toHaveCount(0);
  });

  test("bez zaznaczonych platform nie ma pytania o abonamenty, a powtórne otwarcie korzysta z pamięci", async ({ page }) => {
    const zapytania = await otworz(page, { platformy: [] });
    await expect(page.locator("#m3-upcoming-content")).toContainText("Jesteś na bieżąco");
    await page.waitForTimeout(800);
    expect(zapytania.filter((u) => u.searchParams.has("watch_region"))).toEqual([]);
    zapytania.length = 0;
    await page.reload();
    await page.waitForTimeout(800);
    expect(zapytania.filter((u) => u.pathname.includes("discover"))).toEqual([]);
  });

  test("karty VOD mieszczą się na telefonie", async ({ page }) => {
    await otworz(page, { szerokosc: 320 });
    await expect(sekcja(page, NOWE_VOD)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
});
