import { test, expect } from "@playwright/test";

// Przełączenie filmu na „Do obejrzenia” kasowało ocenę bez pytania, a powrót na „Obejrzane”
// nadpisywał datę seansu dzisiejszą. Komunikat ma przycisk „Cofnij”, który przywraca wszystko.
const FILM = { uuid: "m-1", title: "Parthenope", status: "watched", rating: 3, watch_date: "2026-02-21 20:02:43", release_date: "2024-01-01" };
const PLANOWANY = { uuid: "m-2", title: "Planowany", status: "watchlist", rating: null, release_date: "2020-01-01" };

async function otworz(page, tryb = "client") {
  const zapisy = [];
  await page.addInitScript(([filmy, t]) => {
    if (localStorage.getItem("cinelog_database")) return; // odświeżenie strony zachowuje zmiany
    localStorage.setItem("cinelog_database", JSON.stringify({ updated_at: "2026-12-01T10:00:00.000Z", movies: filmy, shows: [] }));
    localStorage.setItem("cinelog_active_mode", t);
    if (t === "client") localStorage.setItem("cinelog_user_imported", "true");
  }, [[FILM, PLANOWANY], tryb]);
  await page.route(/^https:\/\/(api\.themoviedb\.org|www\.omdbapi\.com|api\.tvmaze\.com)\//, (r) => r.abort());
  await page.route((url) => url.pathname.startsWith("/api/"), (r) => {
    const zapytanie = r.request();
    const { pathname } = new URL(zapytanie.url());
    if (tryb !== "flask") return r.abort();
    if (zapytanie.method() === "PUT") {
      zapisy.push({ pathname, tresc: zapytanie.postDataJSON() });
      return r.fulfill({ json: {} });
    }
    if (pathname === "/api/movies") return r.fulfill({ json: [FILM, PLANOWANY] });
    if (pathname === "/api/shows") return r.fulfill({ json: [] });
    return r.fulfill({ status: 404, json: {} });
  });
  await page.goto("/?mode=movies");
  await expect(page.locator("#m3-movies-grid article.m3-card")).toHaveCount(2);
  return zapisy;
}

const karta = (page, tytul) => page.locator("#m3-movies-grid article.m3-card", { hasText: tytul });
const cofnij = (page) => page.locator("#m3-toast-notification").getByRole("button", { name: "Cofnij" });
const wBazie = (page, uuid) => page.evaluate((id) => JSON.parse(localStorage.getItem("cinelog_database")).movies.find((m) => m.uuid === id), uuid);

test.describe("Cofnij po zmianie statusu i oceny filmu", () => {
  test.use({ serviceWorkers: "block" });

  test("w arkuszu: „Do obejrzenia” → „Cofnij” przywraca status, ocenę i datę, także w otwartym arkuszu", async ({ page }) => {
    await page.setViewportSize({ width: 412, height: 915 });
    await otworz(page);
    await karta(page, FILM.title).click();
    await page.locator("#m3-detail-btn-watchlist").click();
    expect(await wBazie(page, "m-1")).toMatchObject({ status: "watchlist", rating: null });

    // Na telefonie komunikat korzysta z szerokości ekranu, a nie z jego połowy.
    const komunikat = await page.locator("#m3-toast-notification").boundingBox();
    expect(komunikat.width).toBeGreaterThan(412 / 2);
    expect(komunikat.width).toBeLessThanOrEqual(412 * 0.9 + 1);

    await cofnij(page).click();
    expect(await wBazie(page, "m-1")).toEqual(FILM);
    await expect(page.locator("#m3-detail-btn-watched")).toHaveClass(/active/);
    await expect(page.locator("#m3-detail-stars .m3-star.active")).toHaveCount(3);
  });

  test("„Cofnij” nie przełącza arkusza, w którym jest już inny film", async ({ page }) => {
    await otworz(page);
    await karta(page, FILM.title).locator(".m3-status-btn").click();
    await karta(page, PLANOWANY.title).click();
    await cofnij(page).click();
    expect(await wBazie(page, "m-1")).toEqual(FILM);
    await expect(page.locator("#m3-sheet-movie-detail")).toContainText(PLANOWANY.title);
    await expect(page.locator("#m3-detail-btn-watchlist")).toHaveClass(/active/);
  });

  test("na karcie: film oznaczony przypadkiem jako obejrzany wraca bez śladu", async ({ page }) => {
    await otworz(page);
    await karta(page, PLANOWANY.title).locator(".m3-status-btn").click();
    expect((await wBazie(page, "m-2")).status).toBe("watched");
    await cofnij(page).click();
    expect(await wBazie(page, "m-2")).toEqual(PLANOWANY);
  });

  test("skasowana lub zmieniona ocena wraca, a pierwsza ocena nie proponuje cofania", async ({ page }) => {
    await otworz(page);
    const gwiazdka = (nr) => karta(page, FILM.title).locator(`.m3-star[data-val="${nr}"]`);
    await gwiazdka(3).click();
    expect((await wBazie(page, "m-1")).rating).toBeNull();
    await cofnij(page).click();
    expect(await wBazie(page, "m-1")).toEqual(FILM);

    await gwiazdka(5).click();
    await cofnij(page).click();
    expect(await wBazie(page, "m-1")).toEqual(FILM);

    await gwiazdka(3).click();
    await gwiazdka(4).click();
    await expect(page.locator("#m3-toast-notification")).toContainText("4★");
    await expect(cofnij(page)).toHaveCount(0);
  });

  test("powrót na „Obejrzane” bez „Cofnij” też przywraca ocenę i datę (arkusz)", async ({ page }) => {
    await otworz(page);
    await karta(page, FILM.title).click();
    await page.locator("#m3-detail-btn-watchlist").click();
    await expect(page.locator("#m3-detail-stars .m3-star.active")).toHaveCount(0);
    await page.locator("#m3-detail-btn-watched").click();
    expect(await wBazie(page, "m-1")).toEqual(FILM);
    await expect(page.locator("#m3-detail-stars .m3-star.active")).toHaveCount(3);
    const komunikat = page.locator("#m3-toast-notification");
    await expect(komunikat).toContainText("3★");
    await expect(komunikat).toContainText("21.02.2026");
  });

  test("powrót na „Obejrzane” z karty zachowuje datę, a „Cofnij” i ponowne oznaczenie daje dzisiejszą", async ({ page }) => {
    await otworz(page);
    const status = karta(page, FILM.title).locator(".m3-status-btn");
    await status.click();
    await status.click();
    expect(await wBazie(page, "m-1")).toEqual(FILM);

    await cofnij(page).click();
    expect((await wBazie(page, "m-1")).status).toBe("watchlist");
    await status.click();
    expect((await wBazie(page, "m-1")).watch_date > FILM.watch_date).toBe(true);
  });

  test("powrót na „Obejrzane” przywraca ocenę i datę także po odświeżeniu strony", async ({ page }) => {
    await otworz(page);
    await karta(page, FILM.title).click();
    await page.locator("#m3-detail-btn-watchlist").click();
    await page.reload();
    expect(await wBazie(page, "m-1")).toMatchObject({ status: "watchlist", rating: null });

    await karta(page, FILM.title).click();
    await page.locator("#m3-detail-btn-watched").click();
    expect(await wBazie(page, "m-1")).toEqual(FILM);
    await expect(page.locator("#m3-detail-stars .m3-star.active")).toHaveCount(3);

    // Zapamiętany seans jest jednorazowy, także po kolejnym odświeżeniu.
    await cofnij(page).click();
    await page.reload();
    await karta(page, FILM.title).locator(".m3-status-btn").click();
    expect((await wBazie(page, "m-1")).watch_date > FILM.watch_date).toBe(true);
  });

  test("uszkodzony zapis zapamiętanych seansów nie blokuje zmiany statusu", async ({ page }) => {
    await otworz(page);
    for (const zepsute of ["{nie-json", "null", "[]", '{"m-1":null}']) {
      await page.evaluate((z) => localStorage.setItem("cinelog_zdjete_seanse", z), zepsute);
      await karta(page, PLANOWANY.title).locator(".m3-status-btn").click();
      expect((await wBazie(page, "m-2")).status).toBe("watched");
      await cofnij(page).click();
      expect((await wBazie(page, "m-2")).status).toBe("watchlist");
    }
  });

  test("po dłuższym czasie „Obejrzane” oznacza nowy seans, a nie powrót do starego", async ({ page }) => {
    await page.clock.setFixedTime(new Date(2026, 11, 23, 12, 0, 0));
    await otworz(page);
    await karta(page, FILM.title).click();
    await page.locator("#m3-detail-btn-watchlist").click();
    await page.clock.setFixedTime(new Date(2026, 11, 23, 12, 11, 0));
    await page.reload();
    await karta(page, FILM.title).click();
    await page.locator("#m3-detail-btn-watched").click();
    expect(await wBazie(page, "m-1")).toMatchObject({ status: "watched", rating: null, watch_date: "2026-12-23 12:11:00" });
  });

  test("w trybie serwera „Cofnij” zapisuje poprzedni stan także na serwerze", async ({ page }) => {
    const zapisy = await otworz(page, "flask");
    await karta(page, FILM.title).click();
    await page.locator("#m3-detail-btn-watchlist").click();
    await expect.poll(() => zapisy.length).toBe(1);
    expect(zapisy[0]).toEqual({ pathname: "/api/movies/m-1", tresc: { status: "watchlist", rating: null } });
    await cofnij(page).click();
    await expect.poll(() => zapisy.length).toBe(2);
    expect(zapisy[1].tresc).toEqual({ status: "watched", rating: 3 });
  });
});
