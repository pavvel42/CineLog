import { state, getGradientForTitle, apiFetch, wybierzTrafienieWTmdb, escapeHtml, safeUrl, bibliotekaNaSerwerze, odmien, poKilkaNaraz, tmdbIdOf, getActiveEnvMode } from './state.js';
import { showToastNotification } from './ui.js';
import { openMovieDetail } from './movies.js';
import { openEpisodeTracker } from './shows.js';
import { openRecPreview } from './recommendations.js';
import { dodajDoKolejki } from './quick-add.js';
import { pobierzFilmySpozaBiblioteki, filmySpozaBiblioteki, aktualneDatyZListy } from './premiery-filmowe.js';
import { pobierzPremieryVod, premieryVod } from './premiery-vod.js';
import { kodOdcinka } from './premiery-seriali.js';
import { opisVod } from './terminy-tmdb.js';

let upcomingData = [];
let isUpcomingLoading = false;
let sprawdzoneSeriale = null; // uuid seriali z biblioteki, o które już pytaliśmy; `null` przed pierwszym wczytaniem
const datyZListy = new Map(); // uuid filmu z listy → aktualny termin z TMDb: { data, opis }
let wczytywanie = null; // trwające wczytanie seriali: { podpis, obietnica }
let uzupelnianie = null; // ostatnie trwające uzupełnianie filmów: { podpis, obietnica }
let kluczFilmow = ""; // klucz TMDb ostatniego uzupełniania; pusty, dopóki zakładka nie była otwarta

/** Start aplikacji otwiera zakładkę dwa razy; ten sam podpis oznacza, że trwające wczytanie wystarczy. */
const podpisBiblioteki = (klucz) => [getActiveEnvMode(), klucz || "", state.movies.length, state.shows.length, state.userVodCountry, ...state.userVodSubscriptions].join("|");

// Dalsza premiera z biblioteki nie dostaje dużej karty, gdy obok są filmy, które wchodzą za kilka dni.
const DNI_DUZEJ_KARTY = 90;

// Ile seriali naraz sprawdzamy w TMDb: przy dużej bibliotece wszystkie zapytania w jednej chwili grożą odmową (HTTP 429).
const ZAPYTAN_NARAZ = 6;

const czekaNaOdcinek = (s) => ["watching", "watchlist", "w_trakcie", "planowane", "w trakcie"].includes((s?.status || "").toLowerCase());

/** Najbliższy odcinek serialu z biblioteki w kształcie karty premiery albo `null`. */
async function premieraSerialu(s, klucz) {
  try {
    let tmdbId = s.tmdb_id;
    if (!tmdbId) {
      const cleanTitle = s.title.replace(/\s*\([^)]*\)/g, "").trim();
      const sRes = await fetch(`https://api.themoviedb.org/3/search/tv?api_key=${klucz}&query=${encodeURIComponent(cleanTitle)}&language=pl-PL`);
      if (sRes.ok) {
        const sData = await sRes.json();
        // Tylko pewne trafienie (tytuł + rok). Wpisu biblioteki NIE nadpisujemy:
        // podmiana identyfikatora na pierwszy lepszy wynik z wyszukiwania
        // podstawiała później opis, obsadę i odcinki innego serialu.
        const trafienie = wybierzTrafienieWTmdb(sData.results, s.title, s.year || s.release_year);
        if (trafienie) tmdbId = trafienie.id;
      }
    }
    if (!tmdbId) return null;

    const r = await fetch(`https://api.themoviedb.org/3/tv/${tmdbId}?api_key=${klucz}&language=pl-PL`);
    if (!r.ok) return null;
    const detail = await r.json();
    const odcinek = detail.next_episode_to_air;
    const wspolne = {
      id: s.uuid,
      title: s.title,
      media_type: "tv",
      poster_url: naPlakat(detail.poster_path) || s.poster_url,
      series_status: detail.status,
      my_status: s.status
    };
    if (odcinek && odcinek.air_date) {
      const kod = kodOdcinka(odcinek);
      return {
        ...wspolne,
        release_date: odcinek.air_date,
        days_left: Math.max(0, dniDo(odcinek.air_date)),
        badge_type: "episode_airing",
        episode_info: { season: odcinek.season_number, episode: odcinek.episode_number, code: kod, name: odcinek.name || "" },
        status_label: odcinek.name ? `${kod} • ${odcinek.name}` : kod
      };
    }
    if (detail.status === "Returning Series" || detail.status === "In Production") {
      return { ...wspolne, release_date: "", days_left: 9999, badge_type: "in_production", episode_info: null, status_label: "Kolejny sezon zapowiedziany" };
    }
  } catch (e) { console.debug("CineLog: TMDb nie odpowiedział (najbliższy odcinek)", e); }
  return null;
}

/** Seriale dodane albo wznowione po wczytaniu zakładki: pytamy tylko o nie, zamiast wczytywać wszystko od nowa. */
async function dosprawdzSeriale() {
  const klucz = localStorage.getItem("cinelog_tmdb_key");
  if (!klucz || !sprawdzoneSeriale || isUpcomingLoading) return;
  const nowe = state.shows.filter(s => czekaNaOdcinek(s) && !sprawdzoneSeriale.has(s.uuid));
  if (!nowe.length) return;
  nowe.forEach(s => sprawdzoneSeriale.add(s.uuid));
  const premiery = (await poKilkaNaraz(nowe, ZAPYTAN_NARAZ, s => premieraSerialu(s, klucz))).filter(Boolean);
  if (!premiery.length) return;
  const swieze = new Set(premiery.map(p => p.id));
  upcomingData = [...upcomingData.filter(i => !swieze.has(i.id)), ...premiery];
  if (!isUpcomingLoading) renderUpcoming();
}

function odswiezWidok() {
  if (isUpcomingLoading) return;
  renderUpcoming();
  dosprawdzSeriale();
}

const WCZYTYWANIE_HTML = `
  <div style="text-align: center; padding: 60px 20px; color: var(--md-sys-color-on-surface-variant);">
    <span class="material-symbols-rounded" style="font-size: 44px; animation: spin 1s linear infinite; color: var(--md-sys-color-primary);">sync</span>
    <p style="margin-top: 14px; font-weight: 700; font-size: 1rem; color: var(--md-sys-color-on-surface);">Sprawdzam premiery dla Twojej biblioteki...</p>
    <p style="font-size: 0.82rem; opacity: 0.8; margin-top: 4px;">Przy dużej bibliotece może to potrwać kilkanaście sekund</p>
  </div>
`;

/** Zakładka pokazuje tylko rodzaj wybrany przełącznikiem Filmy/Seriale w nawigacji. */
const RODZAJE = {
  movies: {
    typ: "movie",
    opis: "Filmy z Twojej listy, premiery kinowe i VOD oraz kontynuacje tego, co znasz",
    pusto: "Filmy z Twojej listy „Do obejrzenia” miały już premierę albo nie mają jeszcze ogłoszonej daty."
  },
  shows: {
    typ: "tv",
    opis: "Nowe odcinki Twoich seriali, debiuty i nowości na Twoich platformach",
    pusto: "Seriale z Twojej biblioteki nie mają teraz ogłoszonej daty kolejnego odcinka."
  }
};
const biezacyRodzaj = () => RODZAJE[state.mode === "shows" ? "shows" : "movies"];

function pokazOpis() {
  const el = document.getElementById("m3-upcoming-opis");
  if (el) el.innerText = biezacyRodzaj().opis;
}

export function loadUpcomingData(forceRefresh = false) {
  pokazOpis();
  const podpis = podpisBiblioteki(localStorage.getItem("cinelog_tmdb_key"));
  if (!forceRefresh && wczytywanie?.podpis === podpis) return wczytywanie.obietnica;
  const biezace = { podpis, obietnica: wczytajPremiery(forceRefresh) };
  wczytywanie = biezace;
  return biezace.obietnica.finally(() => { if (wczytywanie === biezace) wczytywanie = null; });
}

async function wczytajPremiery(forceRefresh) {
  const contentEl = document.getElementById("m3-upcoming-content");
  if (!contentEl) return;

  if (upcomingData.length === 0 || forceRefresh) {
    isUpcomingLoading = true;
    contentEl.innerHTML = WCZYTYWANIE_HTML;

    try {
      const localKey = localStorage.getItem("cinelog_tmdb_key");

      let items = [];

      // 1. Harmonogram z serwera — tylko dla biblioteki serwera. /api/upcoming liczy premiery
      //    z bazy serwera, więc w trybie klienta i demo pokazywałby cudzą bibliotekę.
      if (bibliotekaNaSerwerze()) {
        try {
          const res = await apiFetch(forceRefresh ? "/api/upcoming?refresh=1" : "/api/upcoming");
          const data = await res.json();
          items = data.items || [];
        } catch (e) { console.debug("CineLog: radar premier z backendu niedostępny", e); }
      }

      // 2. Client-side fallback for TV shows if Flask returned none
      const existingTvTitles = new Set(items.filter(i => i.media_type === "tv").map(i => i.title.toLowerCase().trim()));
      const candidateShows = (state.shows || []).filter(czekaNaOdcinek);

      if (localKey && candidateShows.length > 0 && existingTvTitles.size === 0) {
        const sprawdzone = await poKilkaNaraz(candidateShows, ZAPYTAN_NARAZ, s => premieraSerialu(s, localKey));
        const fetchedShows = sprawdzone.filter(Boolean);
        fetchedShows.forEach(fs => {
          if (!existingTvTitles.has(fs.title.toLowerCase().trim())) {
            existingTvTitles.add(fs.title.toLowerCase().trim());
            items.push(fs);
          }
        });
      }

      upcomingData = items;
      sprawdzoneSeriale = new Set(candidateShows.map(s => s.uuid));
      if (localKey) uzupelnijFilmy(localKey, forceRefresh);
    } catch (err) {
      console.error("Upcoming fetch error:", err);
    } finally {
      isUpcomingLoading = false;
    }
  }

  odswiezWidok();
}

const pokazPoWczytaniu = () => { if (!isUpcomingLoading) renderUpcoming(); };

/**
 * Filmy dochodzą w tle: seriale są już widoczne, a sprawdzenie dużej biblioteki trwa kilkanaście sekund.
 * Uzupełnienia idą po kolei, więc następne korzysta z pamięci zapisanej przez poprzednie.
 */
function uzupelnijFilmy(klucz, odswiez) {
  kluczFilmow = klucz;
  const podpis = podpisBiblioteki(klucz);
  if (uzupelnianie?.podpis === podpis) return;
  const poprzednie = uzupelnianie?.obietnica;
  const biezace = { podpis };
  uzupelnianie = biezace;
  biezace.obietnica = Promise.resolve(poprzednie).then(() => pobierzFilmy(klucz, odswiez)).finally(() => {
    if (uzupelnianie === biezace) uzupelnianie = null;
    pokazPoWczytaniu();
  });
}

async function pobierzFilmy(klucz, odswiez) {
  if (odswiez) datyZListy.clear();
  try {
    await pobierzFilmySpozaBiblioteki(klucz, odswiez, async () => {
      pokazPoWczytaniu();
      await Promise.all([
        aktualneDatyZListy(klucz, datyZListy).then(pokazPoWczytaniu),
        pobierzPremieryVod(klucz, odswiez).then(pokazPoWczytaniu)
      ]);
    });
  } catch (e) { console.warn("CineLog: nie udało się uzupełnić premier filmowych", e); }
}

const dniDo = (data) => Math.ceil((naDate(data) - new Date()) / 86_400_000) || 0;

const naPlakat = (sciezka) => (sciezka ? `https://image.tmdb.org/t/p/w500${sciezka}` : "");

/** Filmy z listy „Do obejrzenia”, które mają premierę przed sobą. */
function filmyZListy(terminy) {
  const zSerwera = new Set(upcomingData.filter(i => i.media_type === "movie").flatMap(i => [i.id, i.title]));
  return (state.movies || []).filter(Boolean).flatMap(m => {
    const st = (m.status || "").toLowerCase();
    if (st !== "watchlist" && st !== "planowane" && st !== "do obejrzenia") return [];
    if (zSerwera.has(m.uuid) || zSerwera.has(m.title)) return [];
    const termin = datyZListy.get(m.uuid) || terminy.get(tmdbIdOf(m.tmdb_id));
    const data = String(termin?.data || m.release_date || (m.release_year ? `${m.release_year}-12-31` : "")).slice(0, 10);
    if (!isIsoDate(data) || dniDo(data) < 0) return [];
    return [{
      id: m.uuid,
      title: m.title,
      media_type: "movie",
      poster_url: m.poster_url,
      release_date: data,
      days_left: dniDo(data),
      status_label: termin?.opis || "Premiera kinowa / VOD"
    }];
  });
}

/** Seriale obejrzane do końca, które mają już datę nowego odcinka. */
function powracajaceSeriale(powroty) {
  const wgId = new Map(powroty.map(p => [p.tmdb_id, p]));
  const pokazane = new Set(upcomingData.map(i => i.id));
  return (state.shows || []).flatMap(s => {
    const powrot = s?.status === "watched" && !pokazane.has(s.uuid) && wgId.get(tmdbIdOf(s.tmdb_id));
    if (!powrot) return [];
    return [{
      id: s.uuid,
      title: s.title,
      media_type: "tv",
      poster_url: s.poster_url,
      release_date: powrot.release_date,
      days_left: dniDo(powrot.release_date),
      status_label: powrot.opis
    }];
  });
}

/** Pozycja spoza biblioteki w kształcie karty premiery; `spoza` włącza przycisk „+” i podgląd zamiast karty z biblioteki. */
const spozaBiblioteki = (film, opis, rodzaj = "movie") => ({
  id: `tmdb-${rodzaj}-${film.tmdb_id}`,
  tmdb_id: film.tmdb_id,
  title: film.title,
  media_type: rodzaj,
  poster_url: naPlakat(film.poster_path),
  release_date: film.release_date,
  days_left: dniDo(film.release_date),
  status_label: opis,
  spoza: true
});

const wgTerminu = (a, b) => a.days_left - b.days_left;
const odNajnowszych = (a, b) => b.days_left - a.days_left;

/** Wszystko, co pokazuje zakładka: premiery z biblioteki oraz filmy i seriale spoza niej. */
function zbierzPremiery() {
  const { kina, kontynuacje, datyKin } = filmySpozaBiblioteki();
  const { wkrotce, nowosci, terminy: terminyVod, debiuty, noweSeriale, powroty } = premieryVod(new Set([...kina, ...kontynuacje].map(f => f.tmdb_id)));
  const terminy = new Map([
    ...terminyVod.map(f => [f.tmdb_id, { data: f.release_date, opis: opisVod(f) }]),
    ...[...datyKin].map(([id, data]) => [id, { data, opis: "Premiera kinowa" }])
  ]);
  return {
    zBiblioteki: [...upcomingData, ...powracajaceSeriale(powroty), ...filmyZListy(terminy)].sort(wgTerminu),
    kina: kina.map(f => spozaBiblioteki(f, "Premiera kinowa")).sort(wgTerminu),
    kontynuacje: kontynuacje.map(f => spozaBiblioteki(f, `Kontynuacja: ${f.po}`)).sort(wgTerminu),
    vod: wkrotce.map(f => spozaBiblioteki(f, opisVod(f))).sort(wgTerminu),
    nowosci: nowosci.map(f => spozaBiblioteki(f, opisVod(f))).sort(odNajnowszych),
    debiuty: debiuty.map(s => spozaBiblioteki(s, opisVod(s), "tv")).sort(wgTerminu),
    noweSeriale: noweSeriale.map(s => spozaBiblioteki(s, opisVod(s), "tv")).sort(odNajnowszych)
  };
}

const naDate = (dateStr) => new Date(`${dateStr}T00:00:00`);

function dzienTygodnia(dateStr) {
  const d = naDate(dateStr);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("pl-PL", { weekday: "long" });
}

function formatDatePL(dateStr) {
  const d = naDate(dateStr);
  return Number.isNaN(d.getTime()) ? String(dateStr) : d.toLocaleDateString("pl-PL", { day: "numeric", month: "short", year: "numeric" });
}

/** Plakat albo jego zastępnik z tytułem. Dane z TMDb/biblioteki trafiają do HTML tylko po escapowaniu. */
function plakatHtml(it) {
  const safeTitle = escapeHtml(it.title);
  const posterSrc = safeUrl(it.poster_url);
  const zastepnik = (display) => `<div class="m3-upcoming-poster" style="display: ${display}; align-items: center; justify-content: center; background: ${getGradientForTitle(it.title)}; font-size: 10px; color: #fff; font-weight: 700; text-align: center; padding: 4px;">${safeTitle}</div>`;
  return posterSrc
    ? `<img src="${escapeHtml(posterSrc)}" alt="${safeTitle}" class="m3-upcoming-poster" loading="lazy" data-fallback-display="flex">${zastepnik("none")}`
    : zastepnik("flex");
}

function najblizszaHtml(it) {
  const dni = Number(it.days_left);
  const liczba = dni === 0 ? "Dziś" : dni === 1 ? "Jutro" : String(dni);
  return `
    <div class="m3-upcoming-card m3-upcoming-hero" data-id="${escapeHtml(it.id)}" data-type="${escapeHtml(it.media_type)}" data-title="${escapeHtml(it.title)}">
      ${plakatHtml(it)}
      <div class="m3-upcoming-body">
        <div>
          <div class="m3-upcoming-hero-label">Najbliższa premiera</div>
          <div class="m3-upcoming-title">${escapeHtml(it.title)}</div>
        </div>
        <div>
          <div class="m3-upcoming-hero-countdown"><span class="m3-upcoming-hero-number">${escapeHtml(liczba)}</span>${dni > 1 ? `<span>${odmien(dni, "dzień", "dni", "dni")}</span>` : ""}</div>
          <div class="m3-upcoming-subtitle">${escapeHtml(it.status_label || "")}</div>
          <div class="m3-upcoming-hero-date">${escapeHtml(formatDatePL(it.release_date))}</div>
        </div>
      </div>
    </div>
  `;
}

function renderUpcoming() {
  const contentEl = document.getElementById("m3-upcoming-content");
  if (!contentEl) return;

  const premiery = zbierzPremiery();
  const rodzaj = biezacyRodzaj();
  const pasuje = it => it.media_type === rodzaj.typ;
  const filtered = premiery.zBiblioteki.filter(pasuje);
  const kina = premiery.kina.filter(pasuje);
  const kontynuacje = premiery.kontynuacje.filter(pasuje);
  const vod = premiery.vod.filter(pasuje);
  const nowosci = premiery.nowosci.filter(pasuje);
  const debiuty = premiery.debiuty.filter(pasuje);
  const noweSeriale = premiery.noweSeriale.filter(pasuje);
  const spoza = [...kina, ...vod, ...nowosci, ...kontynuacje, ...debiuty, ...noweSeriale];

  if (filtered.length + spoza.length === 0) {
    if (uzupelnianie) {
      contentEl.innerHTML = WCZYTYWANIE_HTML;
      return;
    }
    contentEl.innerHTML = `
      <div style="text-align: center; padding: 60px 24px; color: var(--md-sys-color-on-surface-variant); background: var(--md-sys-color-surface-container); border-radius: var(--md-corner-xl); border: 1px solid var(--md-sys-color-outline-variant); max-width: 650px; margin: 20px auto;">
        <div style="width: 56px; height: 56px; border-radius: var(--md-corner-l); background: var(--md-sys-color-primary-container); color: var(--md-sys-color-on-primary-container); display: flex; align-items: center; justify-content: center; margin: 0 auto 16px auto;">
          <span class="material-symbols-rounded" style="font-size: 32px;">calendar_month</span>
        </div>
        <h3 style="font-size: 1.15rem; font-weight: 700; color: var(--md-sys-color-on-surface); margin-bottom: 6px;">Jesteś na bieżąco!</h3>
        <p style="font-size: 0.86rem; line-height: 1.5; color: var(--md-sys-color-on-surface-variant); margin-bottom: 14px;">
          ${rodzaj.pusto}<br>
          Gdy TMDb poda nową datę, premiera pojawi się tutaj z odliczaniem dni.
        </p>
        <button type="button" class="m3-btn-action-primary" data-action="refresh-upcoming">
          <span class="material-symbols-rounded" style="font-size: 18px;">sync</span>
          <span>Odśwież harmonogram</span>
        </button>
      </div>
    `;
    // CSP blokuje atrybuty onclick — akcję podpinamy zdarzeniem.
    const refreshUpcomingBtn = contentEl.querySelector("[data-action='refresh-upcoming']");
    if (refreshUpcomingBtn) {
      refreshUpcomingBtn.addEventListener("click", () => loadUpcomingData(true));
    }
    return;
  }

  // Najbliższa premiera z datą dostaje dużą kartę i nie powtarza się na liście niżej.
  const granica = spoza.length > 0 ? DNI_DUZEJ_KARTY : 9998;
  const najblizsza = filtered.find(i => i.days_left >= 0 && i.days_left <= granica);
  const reszta = filtered.filter(i => i !== najblizsza);
  const thisWeek = reszta.filter(i => i.days_left >= 0 && i.days_left <= 7);
  const thisMonth = reszta.filter(i => i.days_left >= 8 && i.days_left <= 30);
  const future = reszta.filter(i => i.days_left >= 31 && i.days_left < 9999);
  const inProd = reszta.filter(i => i.days_left === 9999);

  let html = "";

  const createCardHtml = (it) => {
    let countdownBadge = "";
    if (it.days_left === 0) {
      countdownBadge = `<span class="m3-countdown-badge today"><span class="material-symbols-rounded" style="font-size: 14px;">local_fire_department</span> Premiera Dzisiaj!</span>`;
    } else if (it.days_left < 0) {
      countdownBadge = `<span class="m3-countdown-badge normal"><span class="material-symbols-rounded" style="font-size: 14px;">play_circle</span> ${escapeHtml(it.days_left === -1 ? "Od wczoraj" : `${-it.days_left} dni temu`)}</span>`;
    } else if (it.days_left === 1) {
      countdownBadge = `<span class="m3-countdown-badge urgent"><span class="material-symbols-rounded" style="font-size: 14px;">schedule</span> Jutro! (${escapeHtml(dzienTygodnia(it.release_date))})</span>`;
    } else if (it.days_left <= 7) {
      countdownBadge = `<span class="m3-countdown-badge urgent"><span class="material-symbols-rounded" style="font-size: 14px;">hourglass_top</span> Za ${escapeHtml(it.days_left)} dni (${escapeHtml(dzienTygodnia(it.release_date))})</span>`;
    } else if (it.days_left < 9999) {
      countdownBadge = `<span class="m3-countdown-badge normal"><span class="material-symbols-rounded" style="font-size: 14px;">calendar_month</span> Za ${escapeHtml(it.days_left)} dni</span>`;
    } else {
      countdownBadge = `<span class="m3-countdown-badge in-prod"><span class="material-symbols-rounded" style="font-size: 14px;">movie_filter</span> Bez daty</span>`;
    }

    const typeBadge = it.media_type === "tv"
      ? `<span class="m3-meta-badge" style="font-size: 11px; padding: 2px 6px;"><span class="material-symbols-rounded" style="font-size: 12px;">tv</span> Serial</span>`
      : `<span class="m3-meta-badge" style="font-size: 11px; padding: 2px 6px;"><span class="material-symbols-rounded" style="font-size: 12px;">movie</span> Film</span>`;

    const safeTitle = escapeHtml(it.title);
    const posterHtml = plakatHtml(it);

    const dodajHtml = it.spoza
      ? `<button type="button" class="m3-upcoming-add" aria-label="Dodaj „${safeTitle}” do listy Do obejrzenia" title="Dodaj do listy Do obejrzenia"><span class="material-symbols-rounded" aria-hidden="true">add</span></button>`
      : "";

    return `
      <div class="m3-upcoming-card" data-id="${escapeHtml(it.id)}" data-type="${escapeHtml(it.media_type)}" data-title="${safeTitle}">
        ${posterHtml}
        <div class="m3-upcoming-body">
          <div>
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 4px;">
              ${typeBadge}
              ${it.release_date ? `<span style="font-size: 0.72rem; color: var(--md-sys-color-on-surface-variant); font-weight: 600; white-space: nowrap;">${escapeHtml(formatDatePL(it.release_date))}</span>` : ''}
            </div>
            <div class="m3-upcoming-title" title="${safeTitle}">${safeTitle}</div>
            <div class="m3-upcoming-subtitle">${escapeHtml(it.status_label || '')}</div>
          </div>
          <div class="m3-upcoming-footer">
            ${countdownBadge}
            ${dodajHtml}
          </div>
        </div>
      </div>
    `;
  };

  const createSection = (title, icon, items, badgeClass = "") => {
    if (items.length === 0) return "";
    return `
      <section class="m3-upcoming-section">
        <div class="m3-upcoming-section-header">
          <span class="material-symbols-rounded" style="font-size: 22px; color: var(--md-sys-color-primary);">${icon}</span>
          <span>${title}</span>
          <span class="m3-upcoming-section-badge ${badgeClass}">${items.length}</span>
        </div>
        <div class="m3-upcoming-grid">
          ${items.map(createCardHtml).join("")}
        </div>
      </section>
    `;
  };

  if (najblizsza) html += najblizszaHtml(najblizsza);
  // Duża karta jest poza licznikami sekcji, więc sekcja z jej terminem mówi „także”.
  const dniNajblizszej = najblizsza ? najblizsza.days_left : Infinity;
  html += createSection(dniNajblizszej <= 7 ? "Także w tym tygodniu" : "W tym tygodniu", "local_fire_department", thisWeek);
  html += createSection(dniNajblizszej >= 8 && dniNajblizszej <= 30 ? "Także w tym miesiącu" : "W tym miesiącu", "calendar_view_month", thisMonth);
  html += createSection("Wkrótce w kinach", "local_movies", kina);
  html += createSection("Filmy wkrótce na VOD", "live_tv", vod);
  html += createSection("Seriale wkrótce na VOD", "tv", debiuty);
  html += createSection("Nowe filmy na Twoich platformach", "new_releases", nowosci);
  html += createSection("Nowe seriale na Twoich platformach", "new_releases", noweSeriale);
  html += createSection("Kontynuacje filmów, które znasz", "movie_filter", kontynuacje);
  html += createSection("Później", "hourglass_empty", future);
  html += createSection("Zapowiedziane / W produkcji (Data do potwierdzenia)", "precision_manufacturing", inProd);

  contentEl.innerHTML = html;

  const spozaWgId = new Map(spoza.map(f => [f.id, f]));
  contentEl.querySelectorAll(".m3-upcoming-card").forEach(card => {
    const film = spozaWgId.get(card.getAttribute("data-id"));
    if (film) {
      card.addEventListener("click", () => openRecPreview(film));
      const dodaj = card.querySelector(".m3-upcoming-add");
      dodaj.addEventListener("click", async (e) => {
        e.stopPropagation();
        dodaj.disabled = true;
        await dodajDoKolejki(film);
        odswiezWidok();
      });
      return;
    }
    card.addEventListener("click", () => {
      const type = card.getAttribute("data-type");
      const title = card.getAttribute("data-title");
      if (type === "movie") {
        const found = state.movies.find(m => m.title === title || m.uuid === card.getAttribute("data-id"));
        if (found) openMovieDetail(found);
      } else {
        const found = state.shows.find(s => s.title === title || s.uuid === card.getAttribute("data-id"));
        if (found) openEpisodeTracker(found);
      }
    });
  });
}

/** Tekst wartości iCalendar (RFC 5545 §3.3.11): `\`, `;`, `,` i nowa linia wymagają ukośnika. */
function escapeIcsText(value) {
  return String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

/** Liczba oktetów UTF-8 jednego punktu kodowego. */
function utf8Length(codePoint) {
  if (codePoint <= 0x7F) return 1;
  if (codePoint <= 0x7FF) return 2;
  if (codePoint <= 0xFFFF) return 3;
  return 4;
}

/** Zawija linię do 75 oktetów (RFC 5545 §3.1); kontynuacja zaczyna się od spacji, znaków wielobajtowych nie tnie. */
function foldIcsLine(line) {
  const parts = [];
  let current = "";
  let bytes = 0;
  for (const ch of line) {
    const size = utf8Length(ch.codePointAt(0));
    if (bytes + size > 75) {
      parts.push(current);
      current = " ";
      bytes = 1;
    }
    current += ch;
    bytes += size;
  }
  parts.push(current);
  return parts.join("\r\n");
}

/** Czy tekst to istniejąca data kalendarzowa RRRR-MM-DD (np. nie 2026-02-30). */
function isIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10) === value;
}

/** Dzień po `RRRR-MM-DD` w formacie `RRRRMMDD` (DTEND wydarzenia całodniowego jest wyłączny). */
function nextDayIcs(isoDate) {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10).replace(/-/g, "");
}

function exportCalendarICS() {
  // Kalendarz dostaje tylko premiery z biblioteki; kina, VOD i kontynuacje to propozycje.
  const premiery = zbierzPremiery().zBiblioteki;
  if (premiery.length === 0) {
    showToastNotification("Brak nadchodzących premier do wyeksportowania.", "info");
    return;
  }

  const validItems = premiery.filter(it => it.release_date && isIsoDate(it.release_date));
  if (validItems.length === 0) {
    showToastNotification("Brak pozycji z potwierdzoną dokładną datą premiery.", "info");
    return;
  }

  let ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//CineLog//Harmonogram Premier i Emisji//PL",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:CineLog Premiery i Odcinki",
    "X-WR-TIMEZONE:UTC"
  ];

  validItems.forEach(it => {
    const dStr = it.release_date.replace(/-/g, "");
    const nowStr = new Date().toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
    const uid = `cinelog-${String(it.id || it.title).replace(/[^\w-]+/g, "_")}-${dStr}@cinelog.app`;
    const summary = it.media_type === "tv"
      ? `📺 Premiera odcinka: ${it.title} (${it.status_label || 'Nowy odcinek'})`
      : `🎬 Premiera filmu: ${it.title}`;
    const description = [
      `Premiera w CineLog: ${it.title}`,
      `Status: ${it.status_label || 'Wkrótce'}`,
      `Typ: ${it.media_type === 'tv' ? 'Serial' : 'Film'}`
    ].map(escapeIcsText).join("\\n");

    ics.push(
      "BEGIN:VEVENT",
      `UID:${uid}`,
      `DTSTAMP:${nowStr}`,
      `DTSTART;VALUE=DATE:${dStr}`,
      `DTEND;VALUE=DATE:${nextDayIcs(it.release_date)}`,
      `SUMMARY:${escapeIcsText(summary)}`,
      `DESCRIPTION:${description}`,
      "STATUS:CONFIRMED",
      "TRANSP:TRANSPARENT",
      "END:VEVENT"
    );
  });

  ics.push("END:VCALENDAR");

  const blob = new Blob([ics.map(foldIcsLine).join("\r\n") + "\r\n"], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "cinelog-premiery.ics";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);

  showToastNotification(`Wyeksportowano ${validItems.length} premier do pliku cinelog-premiery.ics!`, "success");
}

export function initUpcomingActions() {
  const refreshBtn = document.getElementById("m3-upcoming-refresh-btn");
  if (refreshBtn) {
    refreshBtn.addEventListener("click", () => {
      loadUpcomingData(true);
    });
  }

  const exportIcsBtn = document.getElementById("m3-upcoming-export-ics-btn");
  if (exportIcsBtn) {
    exportIcsBtn.addEventListener("click", () => {
      exportCalendarICS();
    });
  }
}

window.loadUpcomingData = loadUpcomingData;
window.odswiezWidokPremier = odswiezWidok;
window.odswiezPremieryPoZmianieVod = () => {
  if (!kluczFilmow) return;
  datyZListy.clear();
  window.odswiezWidokPremier();
  uzupelnijFilmy(kluczFilmow, false);
};
window.exportCalendarICS = exportCalendarICS;

