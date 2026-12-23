import { test, expect } from "@playwright/test";

// Okno „Oznaczyć poprzednie odcinki?” wyskakiwało przy każdym odcinku poza pierwszym, także gdy
// wszystkie poprzednie były już obejrzane. Pytanie ma sens tylko wtedy, gdy coś jest przeskakiwane.
const DLUGOSCI = { 1: 8, 2: 8, 3: 12 };
const odcinki = (sezon, numery) => numery.map((nr) => ({ episode_id: `o-${sezon}-${nr}`, season: sezon, episode: nr, created_at: "2026-01-01 10:00:00" }));
const doNumeru = (n) => Array.from({ length: n }, (_, i) => i + 1);

/** Otwiera okno odcinków serialu z podanymi obejrzanymi odcinkami, na sezonie `sezon`. */
async function otworz(page, obejrzane, sezon) {
  const ostatni = obejrzane.at(-1);
  const serial = {
    uuid: "s-1", title: "Serial testowy", status: "watching", total_seasons: 3, season_ep_counts: DLUGOSCI,
    episodes_watched: obejrzane, watched_count: obejrzane.length,
    latest_season: ostatni?.season || 1, latest_episode: ostatni?.episode || 0,
  };
  await page.addInitScript((baza) => {
    localStorage.setItem("cinelog_database", JSON.stringify(baza));
    localStorage.setItem("cinelog_active_mode", "client");
    localStorage.setItem("cinelog_user_imported", "true");
  }, { updated_at: "2026-12-01T10:00:00.000Z", movies: [], shows: [serial] });
  await page.route(/^https:\/\/(api\.themoviedb\.org|www\.omdbapi\.com|api\.tvmaze\.com)\//, (r) => r.abort());
  await page.route((url) => url.pathname.startsWith("/api/"), (r) => r.abort());
  await page.goto("/?mode=shows");
  await page.locator("#m3-shows-grid article.m3-card").first().click();
  await expect(page.locator("#m3-sheet-episodes")).toHaveClass(/active/);
  await page.locator("#m3-season-tabs .m3-season-tab").nth(sezon - 1).click();
  await expect(page.locator(`#ep-${sezon}-1`)).toBeVisible();
}

const okno = (page) => page.locator("#m3-smart-batch-modal");
const obejrzane = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("cinelog_database")).shows[0].episodes_watched
  .map((e) => `${e.season}x${e.episode}`));

test.describe("Pytanie o poprzednie odcinki", () => {
  test.use({ serviceWorkers: "block" });

  test("kolejny odcinek po obejrzanych (11 → 12) zaznacza się bez pytania", async ({ page }) => {
    await otworz(page, [...odcinki(1, doNumeru(8)), ...odcinki(2, doNumeru(8)), ...odcinki(3, doNumeru(11))], 3);
    await page.locator("#ep-3-12").click();
    await expect(page.locator("#ep-3-12")).toHaveClass(/watched/);
    await expect(okno(page)).not.toHaveClass(/active/);
    expect(await obejrzane(page)).toHaveLength(28);
  });

  test("pierwszy odcinek nowego sezonu po ukończonym poprzednim: bez pytania", async ({ page }) => {
    await otworz(page, [...odcinki(1, doNumeru(8)), ...odcinki(2, doNumeru(8))], 3);
    await page.locator("#ep-3-1").click();
    await expect(page.locator("#ep-3-1")).toHaveClass(/watched/);
    await expect(okno(page)).not.toHaveClass(/active/);
  });

  test("oglądanie od trzeciego sezonu: kolejny odcinek nie pyta w kółko o pierwsze dwa", async ({ page }) => {
    await otworz(page, odcinki(3, doNumeru(4)), 3);
    await page.locator("#ep-3-5").click();
    await expect(page.locator("#ep-3-5")).toHaveClass(/watched/);
    await expect(okno(page)).not.toHaveClass(/active/);
    expect(await obejrzane(page)).toEqual(["3x1", "3x2", "3x3", "3x4", "3x5"]);
  });

  test("przeskok w sezonie, wcześniejsze sezony obejrzane: pyta tylko o ten sezon", async ({ page }) => {
    await otworz(page, [...odcinki(1, doNumeru(8)), ...odcinki(2, doNumeru(3))], 2);
    await page.locator("#ep-2-6").click();
    await expect(okno(page)).toHaveClass(/active/);
    await expect(page.locator("#m3-btn-batch-all-seasons")).toBeHidden();
    await expect(page.locator("#m3-btn-batch-this-season")).toContainText("Wszystkie poprzednie odcinki (1–6)");
    await page.locator("#m3-btn-batch-this-season").click();
    await expect(page.locator("#ep-2-6")).toHaveClass(/watched/);
    expect(await obejrzane(page)).toHaveLength(14);
  });

  test("przeskok z brakami we wcześniejszych sezonach: są wszystkie opcje", async ({ page }) => {
    await otworz(page, odcinki(1, doNumeru(2)), 2);
    await page.locator("#ep-2-3").click();
    await expect(page.locator("#m3-btn-batch-all-seasons")).toBeVisible();
    await expect(page.locator("#m3-btn-batch-this-season")).toBeVisible();
    await page.locator("#m3-btn-batch-all-seasons").click();
    await expect(page.locator("#ep-2-3")).toHaveClass(/watched/);
    expect(await obejrzane(page)).toHaveLength(11);
  });

  test("pierwszy odcinek sezonu przy nieukończonym poprzednim: pyta o wcześniejsze sezony", async ({ page }) => {
    await otworz(page, odcinki(1, doNumeru(5)), 2);
    await page.locator("#ep-2-1").click();
    await expect(page.locator("#m3-btn-batch-all-seasons")).toBeVisible();
    await expect(page.locator("#m3-btn-batch-this-season")).toBeHidden();
    await page.locator("#m3-btn-batch-only").click();
    await expect(page.locator("#ep-2-1")).toHaveClass(/watched/);
    expect(await obejrzane(page)).toHaveLength(6);
  });
});
