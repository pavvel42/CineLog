import { test, expect } from "@playwright/test";

// Ta sama lista nazywała się raz „Planowane”, raz „Do obejrzenia”, a przycisk „Dodaj”
// zasłaniał karty premier i (na komputerze) ostatni wiersz biblioteki.
const FILMY = Array.from({ length: 30 }, (_, i) => ({ uuid: `m-${i}`, title: `Film numer ${i}`, status: i % 2 ? "watchlist" : "watched", rating: null, release_date: "2020-01-01" }));
const SERIALE = [
  { uuid: "s-1", title: "Serial trwający", status: "watching", episodes_watched: [] },
  { uuid: "s-2", title: "Serial czekający", status: "watchlist", episodes_watched: [] },
];

async function otworz(page, { szerokosc = 412, adres = "/?mode=movies" } = {}) {
  await page.setViewportSize({ width: szerokosc, height: 900 });
  await page.addInitScript((baza) => {
    localStorage.setItem("cinelog_database", JSON.stringify(baza));
    localStorage.setItem("cinelog_active_mode", "client");
    localStorage.setItem("cinelog_user_imported", "true");
  }, { updated_at: "2026-12-01T10:00:00.000Z", movies: FILMY, shows: SERIALE });
  await page.route(/^https:\/\/(api\.themoviedb\.org|www\.omdbapi\.com|api\.tvmaze\.com)\//, (r) => r.abort());
  await page.route((url) => url.pathname.startsWith("/api/"), (r) => r.abort());
  await page.goto(adres);
}

test.describe("Nazwa listy i przycisk „Dodaj”", () => {
  test.use({ serviceWorkers: "block" });

  test("nigdzie w interfejsie nie ma „Planowane”", async ({ page }) => {
    await otworz(page);
    await expect(page.locator("#m3-movies-grid article.m3-card").first()).toBeVisible();
    for (const typ of ["movie", "series"]) {
      await page.evaluate((t) => window.setConfirmedType?.(t), typ);
      await expect(page.locator("#m3-status-label-watchlist")).toHaveText("Do obejrzenia");
    }
    const slady = await page.evaluate(() => {
      const skrypty = document.body.cloneNode(true);
      skrypty.querySelectorAll("script, style").forEach((e) => e.remove());
      return skrypty.innerHTML.match(/planowan\w*/gi) || [];
    });
    expect(slady).toEqual([]);
  });

  test("przełącznik statusu w arkuszu mieści dłuższą nazwę na wąskim telefonie", async ({ page }) => {
    await otworz(page, { szerokosc: 360 });
    await page.locator("#m3-movies-grid article.m3-card").first().click();
    const przycisk = page.locator("#m3-detail-btn-watchlist");
    await expect(przycisk).toContainText("Do obejrzenia");
    const [wPrzycisku, wPrzelaczniku, wArkuszu] = await przycisk.evaluate((e) => {
      const nadmiar = (x) => x.scrollWidth - x.clientWidth;
      return [nadmiar(e), nadmiar(e.parentElement), nadmiar(e.closest(".m3-sheet-content") || e.closest(".m3-bottom-sheet"))];
    });
    expect(Math.max(wPrzycisku, wPrzelaczniku, wArkuszu)).toBeLessThanOrEqual(0);
  });

  test("podpowiedzi asystenta: nowa nazwa listy i prawdziwy status serialu", async ({ page }) => {
    await otworz(page, { adres: "/?mode=shows&tab=recommendations" });
    const pole = page.locator("#m3-rec-ai-input");
    await pole.click();
    await pole.pressSequentially("@Serial");
    const lista = page.locator(".m3-mention-item");
    await expect(lista.filter({ hasText: "Serial trwający" })).toContainText("W trakcie");
    await expect(lista.filter({ hasText: "Serial czekający" })).toContainText("Do obejrzenia");
    await expect(lista.filter({ hasText: "@do_obejrzenia_seriale" })).toHaveCount(1);
  });

  test("asystent rozumie nową i starą nazwę znacznika, a znacznika nie bierze za tytuł", async ({ page }) => {
    await otworz(page);
    const wynik = await page.evaluate(async () => {
      const { state } = await import("/static/js/modules/state.js");
      const { resolveMentionTags } = await import("/static/js/modules/ai.js");
      state.movies = [{ uuid: "a", title: "Do", status: "watched" }, { uuid: "b", title: "Czekający", status: "watchlist" }];
      state.shows = [{ uuid: "c", title: "Trwający", status: "watching" }];
      const kontekst = (t) => resolveMentionTags(t).injectedContext;
      return [kontekst("@do_obejrzenia_filmy"), kontekst("@planowane_filmy"), kontekst("@Trwający")];
    });
    expect(wynik[0]).toBe('[Kontekst @do_obejrzenia_filmy (1)]: "Czekający"');
    expect(wynik[1]).toBe(wynik[0]);
    expect(wynik[2]).toContain("Status: W trakcie |");
  });

  test("premiery: przycisk „Dodaj” znika i wraca na liście", async ({ page }) => {
    await otworz(page);
    const dodaj = page.locator("#m3-fab-add");
    await expect(dodaj).toBeVisible();
    await page.locator('.m3-bottom-nav-item[data-tab="upcoming"]').click();
    await expect(dodaj).toBeHidden();
    await page.locator('.m3-bottom-nav-item[data-tab="all"]').click();
    await expect(dodaj).toBeVisible();
  });

  for (const szerokosc of [360, 800, 1440]) {
    test(`na dole listy „Dodaj” i strzałka w górę nie zasłaniają ostatniej karty (${szerokosc} px)`, async ({ page }) => {
      await otworz(page, { szerokosc });
      const karty = page.locator("#m3-movies-grid article.m3-card");
      await expect(karty).toHaveCount(FILMY.length);
      await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }));
      await expect(page.locator("#m3-scroll-top")).toHaveClass(/show/);
      const [dol, gora] = await page.evaluate(() => [
        Math.max(...[...document.querySelectorAll("#m3-movies-grid article.m3-card")].map((e) => e.getBoundingClientRect().bottom)),
        Math.min(...["m3-fab-add", "m3-scroll-top"].map((id) => document.getElementById(id).getBoundingClientRect().top))]);
      expect(dol).toBeLessThanOrEqual(gora);

      // Rozwinięty „Dodaj” (przewijanie w górę) nie wjeżdża na strzałkę.
      await page.mouse.move(200, 400);
      await page.mouse.wheel(0, -200);
      const krawedzie = () => page.evaluate(() => {
        const r = (id) => document.getElementById(id).getBoundingClientRect();
        return { szerokosc: r("m3-fab-add").width, odstep: r("m3-fab-add").left - r("m3-scroll-top").right, lewa: r("m3-scroll-top").left };
      });
      await expect.poll(async () => (await krawedzie()).szerokosc).toBeGreaterThan(100);
      const k = await krawedzie();
      expect(k.odstep).toBeGreaterThanOrEqual(8);
      expect(k.lewa).toBeGreaterThanOrEqual(0);
      await page.locator("#m3-scroll-top").click();
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    });
  }
});
