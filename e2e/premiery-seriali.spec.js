import { test, expect } from "@playwright/test";

// Zakładka „Premiery” znała tylko seriale z biblioteki. Dochodzą debiuty i nowości na platformach
// użytkownika oraz powroty seriali, które obejrzał do końca.
const dzien = (za) => {
  const d = new Date();
  d.setDate(d.getDate() + za);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const NETFLIX = { id: 213, name: "Netflix" }, HBO = { id: 49, name: "HBO" }, APPLE = { id: 2552, name: "Apple TV" }, NHK = { id: 469, name: "NHK G" };
const serial = (id, name, za, { sieci = [], serwisy = [], gatunki = [18], kraj = "US", jezyk = "en", nastepny = null } = {}) => ({
  id, name, original_name: name, original_language: jezyk, origin_country: [kraj], genre_ids: gatunki, first_air_date: dzien(za), poster_path: null,
  networks: sieci, status: "Returning Series", number_of_seasons: 1, number_of_episodes: 8, seasons: [{ season_number: 1, episode_count: 8 }],
  next_episode_to_air: nastepny && { air_date: dzien(nastepny[0]), season_number: nastepny[1], episode_number: nastepny[2], name: "" },
  "watch/providers": { results: { PL: { flatrate: serwisy.map((provider_id) => ({ provider_id, provider_name: "x" })) } } },
});
const SERIALE = [
  serial(1, "Debiut Netflixa", 8, { sieci: [NETFLIX], nastepny: [8, 1, 1] }),
  serial(2, "Polska produkcja", 20, { sieci: [NETFLIX], kraj: "PL", jezyk: "pl" }),
  serial(3, "Teleturniej", 9, { sieci: [NETFLIX], gatunki: [10764] }),
  serial(4, "Najpierw w japońskiej telewizji", 10, { sieci: [NETFLIX, NHK] }),
  serial(5, "ひらやすみ", 11, { sieci: [NETFLIX], jezyk: "ja" }),
  serial(9, "フジヤマBOY", 14, { sieci: [NETFLIX], jezyk: "ja" }),
  serial(6, "Debiut Apple", 12, { sieci: [APPLE] }),
  serial(7, '<img src=x onerror="window.__xss=1">', 25, { sieci: [HBO] }),
  serial(8, "Już oglądam", 13, { sieci: [NETFLIX], nastepny: [13, 1, 1] }),
  serial(20, "Nowość HBO", -4, { serwisy: [1899], nastepny: [5, 1, 3] }),
  serial(21, "Nowość bez polskiego abonamentu", -6),
  serial(22, "Świeży reality", -2, { serwisy: [8], gatunki: [10764] }),
  serial(30, "Wielki powrót", -900, { nastepny: [40, 3, 1] }),
  serial(31, "Skończony na dobre", -900),
];
const BIBLIOTEKA = [
  { uuid: "s-8", title: "Już oglądam", tmdb_id: 8, status: "watching", episodes_watched: [] },
  { uuid: "s-30", title: "Wielki powrót", tmdb_id: 30, status: "watched", series_status: "Ended", episodes_watched: [] },
  { uuid: "s-31", title: "Skończony na dobre", tmdb_id: 31, status: "watched", series_status: "Ended", episodes_watched: [] },
];

async function otworz(page, { katalog = SERIALE, seriale = BIBLIOTEKA, platformy = ["Netflix", "HBO Max"], szerokosc = 1280, staraPamiec = false } = {}) {
  const zapytania = [];
  await page.setViewportSize({ width: szerokosc, height: 900 });
  await page.addInitScript(({ seriale, platformy, stara }) => {
    if (localStorage.getItem("cinelog_database")) return;
    localStorage.setItem("cinelog_database", JSON.stringify({ updated_at: "2026-12-01T10:00:00.000Z", movies: [], shows: seriale }));
    localStorage.setItem("cinelog_active_mode", "client");
    localStorage.setItem("cinelog_user_imported", "true");
    localStorage.setItem("vod-country", "PL");
    localStorage.setItem("vod-subscriptions", JSON.stringify(platformy));
    localStorage.setItem("cinelog_tmdb_key", "klucz-testowy");
    if (stara) localStorage.setItem("cinelog_premiery_vod", JSON.stringify(stara));
  }, { seriale, platformy, stara: staraPamiec && { znacznik: ["PL", "pl-PL", ...[...platformy].sort()].join("|"), czas: Date.now(), wkrotce: [], nowosci: [] } });
  await page.route("**/api/**", (r) => r.abort());
  await page.route((url) => url.hostname === "api.themoviedb.org", (route) => {
    const url = new URL(route.request().url());
    zapytania.push(url);
    const q = url.searchParams;
    const [, , rodzaj, id] = url.pathname.split("/");
    if (rodzaj === "discover" && id === "tv") {
      const sieci = (q.get("with_networks") || "").split("|").map(Number);
      const wyniki = q.get("with_watch_providers")
        ? katalog.filter((s) => s.id >= 20 && s.id < 30)
        : katalog.filter((s) => (s.id < 20 || s.id >= 100) && s.networks.some((n) => sieci.includes(n.id)) && (!q.get("with_origin_country") || s.origin_country.includes(q.get("with_origin_country"))));
      return route.fulfill({ json: { results: wyniki } });
    }
    if (rodzaj === "discover") return route.fulfill({ json: { results: [] } });
    return route.fulfill({ json: (rodzaj === "tv" && katalog.find((s) => s.id === Number(id))) || { id: Number(id) } });
  });
  await page.goto("/?mode=shows&tab=upcoming");
  return zapytania;
}

const sekcja = (page, tytul) => page.locator(".m3-upcoming-section").filter({ has: page.locator(".m3-upcoming-section-header", { hasText: tytul }) });
const karta = (page, tytul) => page.locator(".m3-upcoming-card", { hasText: tytul });
const WKROTCE = "Seriale wkrótce na VOD";
const NOWE = "Nowe seriale na Twoich platformach";

test.describe("Premiery seriali spoza biblioteki", () => {
  test.use({ serviceWorkers: "block" });

  test("„Seriale wkrótce na VOD”: debiuty z platform użytkownika, bez reality, koprodukcji TV i pozycji z biblioteki", async ({ page }) => {
    await otworz(page);
    await expect(sekcja(page, WKROTCE).locator(".m3-upcoming-title")).toHaveText(["Debiut Netflixa", "Polska produkcja", '<img src=x onerror="window.__xss=1">']);
    await expect(karta(page, "Debiut Netflixa").locator(".m3-upcoming-subtitle")).toHaveText("Netflix • data światowa");
    await expect(karta(page, "Polska produkcja").locator(".m3-upcoming-subtitle")).toHaveText("Netflix");
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();
  });

  test("krajowy debiut mieści się w limicie sekcji, choć zagraniczne są popularniejsze", async ({ page }) => {
    const zagraniczne = Array.from({ length: 15 }, (_, i) => serial(100 + i, `Zagraniczny ${i}`, 5 + i, { sieci: [NETFLIX] }));
    await otworz(page, { katalog: [...zagraniczne, ...SERIALE.filter((s) => s.id === 2)], seriale: [] });
    await expect(sekcja(page, WKROTCE).locator(".m3-upcoming-card")).toHaveCount(12);
    await expect(sekcja(page, WKROTCE)).toContainText("Polska produkcja");
  });

  test("„Nowe seriale na Twoich platformach” i liczniki filtrów", async ({ page }) => {
    await otworz(page);
    await expect(sekcja(page, NOWE).locator(".m3-upcoming-title")).toHaveText(["Nowość HBO"]);
    await expect(karta(page, "Nowość HBO").locator(".m3-upcoming-subtitle")).toHaveText("HBO Max");
    await expect(karta(page, "Nowość HBO").locator(".m3-countdown-badge")).toContainText("4 dni temu");
    await expect(page.locator("#m3-upcoming-count-tv")).toHaveText("6");
    await expect(page.locator("#m3-upcoming-count-movie")).toHaveText("0");
    await page.locator("#m3-upcoming-filter-movie").click();
    await expect(sekcja(page, NOWE)).toHaveCount(0);
    await page.locator("#m3-upcoming-filter-tv").click();
    await expect(sekcja(page, NOWE)).toBeVisible();
  });

  test("obejrzany serial wraca, gdy TMDb zna datę nowego sezonu, mimo zapisanego statusu „Ended”", async ({ page }) => {
    await otworz(page);
    await expect(sekcja(page, "Później").locator(".m3-upcoming-title")).toHaveText(["Wielki powrót"]);
    await expect(karta(page, "Wielki powrót").locator(".m3-upcoming-subtitle")).toHaveText("S03E01");
    await expect(karta(page, "Skończony na dobre")).toHaveCount(0);
  });

  test("„+” dodaje serial i od razu pokazuje jego najbliższy odcinek", async ({ page }) => {
    await otworz(page);
    await karta(page, "Nowość HBO").getByRole("button", { name: /Dodaj .*Nowość HBO/ }).click();
    await expect(sekcja(page, NOWE)).toHaveCount(0);
    await expect(page.locator(".m3-upcoming-hero")).toContainText("Nowość HBO");
    await expect(page.locator(".m3-upcoming-hero .m3-upcoming-hero-number")).toHaveText("5");
    const baza = await page.evaluate(() => JSON.parse(localStorage.getItem("cinelog_database")));
    expect(baza.shows.find((s) => s.tmdb_id === 20)).toMatchObject({ status: "watchlist", total_seasons: 1 });
    expect(baza.movies).toEqual([]);
  });

  test("podgląd serialu przed debiutem proponuje „Do obejrzenia”, a dodany trafia do premier z biblioteki", async ({ page }) => {
    await otworz(page);
    await karta(page, "Debiut Netflixa").locator(".m3-upcoming-title").click();
    await expect(page.locator("#m3-preview-title")).toHaveText("Debiut Netflixa");
    await expect(page.locator("#m3-confirm-status")).toHaveValue("watchlist");
    await page.locator("#m3-confirm-add-form button[type='submit']").click();
    await expect(page.locator(".m3-upcoming-hero")).toContainText("Debiut Netflixa");
    await expect(page.locator(".m3-upcoming-hero .m3-upcoming-hero-number")).toHaveText("8");
  });

  test("pamięć z poprzedniej wersji nie ukrywa seriali, a powtórne otwarcie nie pyta ponownie", async ({ page }) => {
    const zapytania = await otworz(page, { staraPamiec: true });
    await expect(sekcja(page, WKROTCE)).toBeVisible();
    await expect(karta(page, "Wielki powrót")).toBeVisible();
    zapytania.length = 0;
    await page.reload();
    await expect(sekcja(page, WKROTCE)).toBeVisible();
    await page.waitForTimeout(500);
    expect(zapytania.map((u) => u.pathname).filter((p) => /discover|tv\/(1|20|30|31)$/.test(p))).toEqual([]);
  });

  test("bez zaznaczonych platform nie ma pytań o debiuty seriali", async ({ page }) => {
    const zapytania = await otworz(page, { platformy: [] });
    await expect(karta(page, "Już oglądam")).toBeVisible();
    await expect(karta(page, "Wielki powrót")).toBeVisible();
    expect(zapytania.filter((u) => u.pathname.includes("discover/tv"))).toEqual([]);
  });

  test("karty seriali mieszczą się na telefonie", async ({ page }) => {
    await otworz(page, { szerokosc: 320 });
    await expect(sekcja(page, NOWE)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
});
