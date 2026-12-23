// ==========================================================================
// CineLog - TV Shows Management & Episode Tracker Module
// ==========================================================================

import { state, getActiveEnvMode, tmdbIdOf, getGradientForTitle, saveLocalDatabase, syncWindowAliases, escapeHtml, safeUrl, renderListInChunks, apiFetch, isRealDetail, generateUUID, recalculateShowProgress, localTimestamp, wybierzTrafienieWTmdb, pozycjaDoUsuniecia, oznaczUsuniecie, trybBazyWPamieci, bibliotekaNaSerwerze, ileOdcinkow } from './state.js';
import { showToastNotification, showM3ConfirmDialog, renderEmptyState, pokazLicznikBiblioteki, falistyPostep } from './ui.js';
import { updateStats } from './stats.js';
import { getWatchProvidersForTitle, matchVodFilter, ensureVodDataForVisible, getUserLanguage, getCountryDisplayName } from './vod.js';
import { renderCastRail } from './cast.js';
import { sortItems } from './movies.js';
import { openRematchPicker } from './movies.js';
import { streamAiChat, buildSeriesSystemPrompt, formatAiMarkdown, isAiConfigured } from './ai.js';
import { openCloudSyncModal } from './cloud.js';
import { renderOgladajDalej } from './ogladaj-dalej.js';
import { pobierzKolejnoscTvmaze, zbudujMapeOdcinkow, numerCzesci } from './episode-order.js';

let selectedShow = null;
let selectedSeason = 1;
let currentShowMeta = {};
// Numeracja odcinków zgodna z biblioteką (TVDB/TVmaze/Filmweb), używana tylko dla
// sezonów, w których TMDb scala odcinki podwójne i ma ich mniej niż biblioteka.
// null = nie sprawdzano / nie udało się pobrać.
let numeracjaTvmaze = null;
const sezonyWNumeracjiBiblioteki = new Set();
// Licznik generacji trackera (wzorzec z renderListInChunks): każde otwarcie
// trackera unieważnia wciąż lecące asynchroniczne odpowiedzi poprzedniego —
// bez tego opóźnione metadane serialu A nadpisują tracker aktualnie
// otwartego serialu B (wyścig przy szybkim przełączaniu).
let trackerGen = 0;

let completionCheckInFlight = null;
let completionCheckedAt = 0;
// Jedno sprawdzenie na 15 s wystarczy: trasa tylko przechodzi po liście seriali,
// a po zapisie odcinków i tak wymuszamy sprawdzenie od razu (force).
const COMPLETION_CHECK_COOLDOWN_MS = 15_000;

async function runCompletionCheck() {
  const res = await apiFetch("/api/shows/verify_completion", { method: "POST" });
  const data = await res.json();
  if (!data || !data.updated) return false;
  if (Array.isArray(data.shows)) state.shows = data.shows;
  return true;
}

/**
 * Prosi backend o automatyczne oznaczenie seriali obejrzanych do końca
 * (/api/shows/verify_completion) i zwraca true, gdy lista się zmieniła.
 * Reguła "wszystkie odcinki + emisja zakończona" mieszka na serwerze, żeby nie
 * dublować jej w drugim miejscu. Równoległe wejścia w zakładkę nie mnożą żądań,
 * a `force: true` (po zapisie odcinków) omija limit czasu.
 * @param {{force?: boolean}} [opts]
 * @returns {Promise<boolean>}
 */
export async function syncShowsCompletion({ force = false } = {}) {
  if (completionCheckInFlight) return completionCheckInFlight;
  // Trasa uzgadnia bibliotekę SERWERA i odsyła jego listę seriali — w trybie klienta
  // i demo nie ma czego uzgadniać, a odpowiedź zastąpiłaby bibliotekę użytkownika.
  if (!bibliotekaNaSerwerze()) return false;
  if (!force && Date.now() - completionCheckedAt < COMPLETION_CHECK_COOLDOWN_MS) {
    return false;
  }
  completionCheckInFlight = runCompletionCheck()
    .catch((err) => {
      console.warn("Nie udało się zweryfikować ukończenia seriali:", err);
      return false;
    })
    .finally(() => {
      completionCheckInFlight = null;
      completionCheckedAt = Date.now();
    });
  return completionCheckInFlight;
}

export async function renderShows() {
  const grid = document.getElementById("m3-shows-grid");
  if (!grid) return;
  renderOgladajDalej();
  const searchInput = document.getElementById("m3-search-input");
  const searchQuery = searchInput ? searchInput.value.toLowerCase().trim() : "";

  let filtered = (state.shows || []).filter(s => {
    if (!s) return false;
    if ((state.activeShowTab === "watching_shows" || state.activeShowTab === "watching") && s.status !== "watching") return false;
    if ((state.activeShowTab === "watchlist_shows" || state.activeShowTab === "watchlist") && s.status !== "watchlist") return false;
    if ((state.activeShowTab === "watched_shows" || state.activeShowTab === "watched") && s.status !== "watched") return false;
    if ((state.activeShowTab === "favorites_shows" || state.activeShowTab === "favorites") && !s.is_favorite) return false;
    if (state.activeVodFilter === "fav" && !s.is_favorite) return false;
    if ((state.activeShowTab === "top_rated_shows" || state.activeShowTab === "top_rated") && (s.rating === null || s.rating < 4)) return false;

    if (searchQuery) {
      return s.title && s.title.toLowerCase().includes(searchQuery);
    }
    return true;
  });

  if (state.activeVodFilter !== "all" && state.activeVodFilter !== "fav") {
    await ensureVodDataForVisible(filtered, "tv");
    filtered = filtered.filter(s => matchVodFilter(s.title, "tv"));
  }

  filtered = sortItems(filtered, state.sortMode, "series");

  pokazLicznikBiblioteki(filtered.length, "shows");

  grid.innerHTML = "";

  if (filtered.length === 0) {
    renderEmptyState(grid, "seriali", searchInput ? searchInput.value.trim() : "");
    return;
  }

  const buildShowCard = (s) => {
    const card = document.createElement("article");
    card.className = "m3-card";

    let coverHtml = "";
    if (s.poster_url) {
      coverHtml = `
        <img src="${safeUrl(s.poster_url)}" alt="${escapeHtml(s.title)}" loading="lazy">
        <div class="m3-card-cover-fallback" style="background: ${getGradientForTitle(s.title)}; display: none;">${escapeHtml(s.title)}</div>
      `;
    } else {
      coverHtml = `<div class="m3-card-cover-fallback" style="background: ${getGradientForTitle(s.title)}">${escapeHtml(s.title)}</div>`;
    }

    let starsHtml = "";
    for (let i = 1; i <= 5; i++) {
      const active = (s.rating && i <= s.rating) ? "active" : "";
      starsHtml += `<span class="material-symbols-rounded m3-star ${active}" data-val="${i}">star</span>`;
    }

    const isFav = Boolean(s.is_favorite);
    const favActiveClass = isFav ? "is-fav active" : "";
    const favIconStyle = isFav ? "font-variation-settings: 'FILL' 1; color: var(--md-sys-color-favorite);" : "";
    const epCount = s.episodes_watched ? s.episodes_watched.length : (s.watched_count || 0);
    let statusText = "Do obejrzenia";
    let statusColor = "var(--md-sys-color-on-surface-variant)";
    if (s.status === "watched") {
      statusText = "Ukończony";
    } else if (s.status === "watching") {
      statusText = s.caught_up ? "Na bieżąco" : "W trakcie";
      statusColor = s.caught_up ? "var(--md-sys-color-info)" : "var(--md-sys-color-primary)";
    }

    const statusHtml = s.status === "watched"
      ? `<span class="m3-done-badge"><span class="material-symbols-rounded" aria-hidden="true">check</span>${statusText}</span>`
      : `<span style="font-weight: 700; color: ${statusColor}; display: inline-flex; align-items: center; gap: 4px;">
            <span style="display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: ${statusColor};"></span>
            ${statusText}
          </span>`;

    card.innerHTML = `
      <div class="m3-card-cover">
        ${coverHtml}
        <button class="m3-card-fav-btn ${favActiveClass}" data-uuid="${s.uuid}" title="${isFav ? 'Usuń z ulubionych' : 'Dodaj do ulubionych'}">
          <span class="material-symbols-rounded" style="${favIconStyle}">favorite</span>
        </button>
      </div>
      <div class="m3-card-body">
        <div class="m3-card-title">${escapeHtml(s.title)}</div>
        <div class="m3-card-meta">
          <span>${escapeHtml(s.release_date ? s.release_date.split("-")[0] : (s.release_year || ''))}</span>
          ${statusHtml}
          <span>•</span>
          <span>${epCount} odc.</span>
        </div>
        <div class="m3-stars" data-uuid="${s.uuid}">
          ${starsHtml}
        </div>
      </div>
    `;

    card.addEventListener("click", () => {
      openEpisodeTracker(s);
    });

    const coverImg = card.querySelector(".m3-card-cover > img");
    if (coverImg) {
      coverImg.addEventListener("error", () => {
        coverImg.style.display = "none";
        if (coverImg.nextElementSibling) coverImg.nextElementSibling.style.display = "flex";
      });
    }

    const favBtn = card.querySelector(".m3-card-fav-btn");
    favBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleShowFavorite(s.uuid, isFav);
    });

    const starSpans = card.querySelectorAll(".m3-star");
    starSpans.forEach(star => {
      star.addEventListener("click", async (e) => {
        e.stopPropagation();
        const val = parseInt(star.getAttribute("data-val"), 10);
        const nextVal = s.rating === val ? null : val;
        s.rating = nextVal;
        renderShows();
        updateStats();
        saveLocalDatabase();
        if (!bibliotekaNaSerwerze()) return;
        try {
          const res = await apiFetch(`/api/shows/${s.uuid}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ rating: nextVal })
          });
          if (res.ok) {
            s.rating = nextVal;
            renderShows();
            updateStats();
            saveLocalDatabase();
          }
        } catch (err){
          showToastNotification("Nie udało się zapisać oceny na serwerze.", "error");
        }
      });
    });

    return card;
  };

  renderListInChunks(grid, filtered, buildShowCard);
}

export async function openEpisodeTracker(show) {
  const gen = ++trackerGen;
  selectedShow = show;
  selectedSeason = Math.max(show.latest_season || 1, 1);
  currentShowMeta = {};
  numeracjaTvmaze = null;
  sezonyWNumeracjiBiblioteki.clear();

  document.getElementById("m3-ep-show-title").innerText = show.title;
  const progressText = show.latest_progress ? `Postęp: ${show.latest_progress} (${ileOdcinkow(show.watched_count || 0)})` : "Brak obejrzanych odcinków";
  document.getElementById("m3-ep-show-meta").innerText = progressText;

  renderTrackerHeader(show);

  const vodLogosContainer = document.getElementById("m3-show-vod-logos");
  vodLogosContainer.innerHTML = `<span style="font-size: 0.75rem; color: var(--md-sys-color-on-surface-variant);">Szukam VOD...</span>`;

  renderSeasonTabs();
  renderSeasonEpisodes(true);
  document.getElementById("m3-sheet-episodes").classList.add("active");

  getWatchProvidersForTitle(show.title, "tv", show.tmdb_id).then(data => {
    if (gen !== trackerGen) return; // otwarty już inny serial — nie dotykaj jego VOD
    vodLogosContainer.innerHTML = "";
    const flat = data.flatrate || [];
    const free = data.free || [];
    const rent = [...(data.rent || []), ...(data.buy || [])];
    const uniqueRents = [];
    const seen = new Set();
    rent.forEach(r => {
      if (!seen.has(r.name)) {
        seen.add(r.name);
        uniqueRents.push(r);
      }
    });

    const streaming = [...flat, ...free];
    const displayList = streaming.length > 0 ? streaming : uniqueRents;

    if (displayList.length > 0) {
      displayList.forEach(p => {
        const item = document.createElement("a");
        item.className = "m3-vod-logo-badge";
        item.href = data.link || "#";
        item.target = "_blank";
        item.rel = "noopener noreferrer";
        const isFreeService = p.is_free || free.some(f => f.name === p.name);
        const typeLabel = isFreeService ? '(Darmowe / Reklamy)' : (flat.some(f => f.name === p.name) ? '(Abonament)' : '(Wypożycz/Kup)');
        item.title = `${p.name} ${typeLabel}`;
        item.innerHTML = `
          ${p.logo_url ? `<img src="${safeUrl(p.logo_url)}" alt="${escapeHtml(p.name)}">` : `<span class="material-symbols-rounded" style="font-size: 16px;">tv</span>`}
          <span>${escapeHtml(p.name)}</span>
          ${isFreeService ? `<span style="font-size: 0.6875rem; font-weight: 700; color: var(--md-sys-color-primary); background: var(--md-sys-color-primary-container); padding: 1px 6px; border-radius: var(--md-corner-full); margin-left: 2px;">FREE</span>` : ''}
        `;
        vodLogosContainer.appendChild(item);
      });
    } else {
      vodLogosContainer.innerHTML = `<span style="font-size: 0.75rem; color: var(--md-sys-color-on-surface-variant); font-weight: 500;">Brak danych VOD (${getCountryDisplayName(state.userVodCountry)})</span>`;
    }
  });

  try {
    const detail = await fetchTrackerData(show, gen);
    if (gen !== trackerGen) return;
    renderSeasonTabs();
    renderSeasonEpisodes(false);
    applyShowDetailToTracker(show, detail);
  } catch (e) { console.warn("CineLog: tracker: nie udało się wczytać danych serialu", e); }
}

function renderTrackerHeader(show) {
  // Nagłówek trackera: plakat, rok, opis, gwiazdki ocen, odznaki statusu, akcje (fav/AI/rematch/usuń).
// Series Preview Card Elements (Poster, Plot, Metadata, Stars)
const detailImg = document.getElementById("m3-show-detail-img");
const detailMeta = document.getElementById("m3-show-detail-meta");
const detailPlot = document.getElementById("m3-show-detail-plot");
const detailStars = document.getElementById("m3-show-detail-stars");

if (detailImg) {
  const posterBox = detailImg.parentElement;
  if (posterBox) {
    const oldFb = posterBox.querySelector(".m3-poster-fallback");
    if (oldFb) oldFb.remove();
  }
  if (show.poster_url) {
    detailImg.src = show.poster_url;
    detailImg.style.display = "block";
    detailImg.onerror = () => {
      detailImg.style.display = "none";
      if (posterBox && !posterBox.querySelector(".m3-poster-fallback")) {
        const fb = document.createElement("div");
        fb.className = "m3-poster-fallback";
        fb.style.cssText = `width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; background: ${getGradientForTitle(show.title)}; color: #fff; font-weight: 700; font-size: 0.8rem; text-align: center; border-radius: var(--md-corner-m); padding: 6px;`;
        fb.innerText = show.title;
        posterBox.appendChild(fb);
      }
    };
  } else {
    detailImg.style.display = "none";
    if (posterBox && !posterBox.querySelector(".m3-poster-fallback")) {
      const fb = document.createElement("div");
      fb.className = "m3-poster-fallback";
      fb.style.cssText = `width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; background: ${getGradientForTitle(show.title)}; color: #fff; font-weight: 700; font-size: 0.8rem; text-align: center; border-radius: var(--md-corner-m); padding: 6px;`;
      fb.innerText = show.title;
      posterBox.appendChild(fb);
    }
  }
}

if (detailMeta) {
  const y = show.release_date ? show.release_date.split("-")[0] : (show.release_year || "");
  detailMeta.innerText = y ? `${y} • Serial` : "Serial telewizyjny";
}
if (detailPlot) {
  detailPlot.innerText = show.plot || "Wczytywanie szczegółów serialu z TMDb...";
}

if (detailStars) {
  let starsHtml = "";
  for (let i = 1; i <= 5; i++) {
    const active = (show.rating && i <= show.rating) ? "active" : "";
    starsHtml += `<span class="material-symbols-rounded m3-star ${active}" data-val="${i}" style="cursor: pointer; font-size: 18px;">star</span>`;
  }
  detailStars.innerHTML = starsHtml;
  detailStars.querySelectorAll(".m3-star").forEach(star => {
    star.addEventListener("click", async (e) => {
      e.stopPropagation();
      const val = parseInt(star.getAttribute("data-val"), 10);
      const nextVal = show.rating === val ? null : val;
      show.rating = nextVal;
      renderShows();
      updateStats();
      saveLocalDatabase();
      if (!bibliotekaNaSerwerze()) {
        openEpisodeTracker(show);
        return;
      }
      try {
        const res = await apiFetch(`/api/shows/${show.uuid}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ rating: nextVal })
        });
        if (res.ok) {
          show.rating = nextVal;
          renderShows();
          updateStats();
          openEpisodeTracker(show);
        }
      } catch (err){
        showToastNotification("Nie udało się zapisać oceny na serwerze.", "error");
      }
    });
  });
}

const showBadgesRow = document.getElementById("m3-ep-show-badges-row");
if (showBadgesRow) {
  showBadgesRow.innerHTML = "";
  if (show.status === "watched") {
    showBadgesRow.innerHTML += `<span class="m3-meta-badge" style="background: var(--md-sys-color-success-container); color: var(--md-sys-color-success); border: 1px solid transparent;"><span class="material-symbols-rounded" style="font-size: 13px;">task_alt</span> Ukończony (${show.watched_count || 0} odc.)</span>`;
  } else if (show.caught_up) {
    showBadgesRow.innerHTML += `<span class="m3-meta-badge" style="background: var(--md-sys-color-info-container); color: var(--md-sys-color-info); border: 1px solid transparent;"><span class="material-symbols-rounded" style="font-size: 13px;">schedule</span> Na bieżąco (${show.watched_count || 0} odc.)</span>`;
  } else if (show.watched_count) {
    showBadgesRow.innerHTML += `<span class="m3-meta-badge highlight"><span class="material-symbols-rounded" style="font-size: 13px;">play_circle</span> W trakcie (${show.watched_count} odc.)</span>`;
  } else {
    showBadgesRow.innerHTML += `<span class="m3-meta-badge"><span class="material-symbols-rounded" style="font-size: 13px;">bookmark</span> Do obejrzenia</span>`;
  }

  if (show.series_status === "Ended" || show.series_status === "Canceled") {
    showBadgesRow.innerHTML += `<span class="m3-meta-badge" style="opacity: 0.85;"><span class="material-symbols-rounded" style="font-size: 12px;">flag</span> Zakończony serial</span>`;
  } else if (show.in_production || show.series_status === "Returning Series") {
    showBadgesRow.innerHTML += `<span class="m3-meta-badge" style="opacity: 0.85;"><span class="material-symbols-rounded" style="font-size: 12px;">autorenew</span> W produkcji</span>`;
  }
}

const favShowBtn = document.getElementById("m3-btn-fav-show");
if (favShowBtn) {
  const updateShowFavUI = () => {
    const isFav = Boolean(show.is_favorite);
    favShowBtn.className = `m3-card-fav-btn ${isFav ? 'is-fav active' : ''}`;
    favShowBtn.innerHTML = `<span class="material-symbols-rounded" style="${isFav ? 'font-variation-settings: \'FILL\' 1; color: var(--md-sys-color-favorite);' : ''}">favorite</span>`;
    favShowBtn.title = isFav ? "Usuń z ulubionych" : "Dodaj do ulubionych";
  };
  updateShowFavUI();
  favShowBtn.onclick = async () => {
    // Stan zmienia wyłącznie toggleShowFavorite; arkusz tylko go odczytuje (patrz movies.js).
    const zapis = toggleShowFavorite(show.uuid, Boolean(show.is_favorite), show);
    updateShowFavUI();
    await zapis; // serwer mógł odrzucić zapis — wtedy zmiana jest już cofnięta
    updateShowFavUI();
  };
}

const aiAssistantBtn = document.getElementById("m3-btn-ai-show-assistant");
if (aiAssistantBtn) {
  aiAssistantBtn.onclick = () => {
    openSeriesAiModal(show);
  };
}

const rematchShowBtn = document.getElementById("m3-btn-rematch-show");
if (rematchShowBtn) {
  rematchShowBtn.onclick = () => {
    openShowRematchPicker(show);
  };
}

const deleteShowBtn = document.getElementById("m3-btn-delete-show");
if (deleteShowBtn) {
  deleteShowBtn.onclick = async () => {
    const confirmed = await showM3ConfirmDialog({
      title: "Usunąć serial z biblioteki?",
      message: `Czy na pewno chcesz usunąć serial <b>"${show.title}"</b> wraz z całą historią i postępem oglądania?`,
      confirmText: "Usuń serial",
      cancelText: "Anuluj",
      icon: "delete_forever",
      isDestructive: true
    });
    if (!confirmed) return;
    await deleteShow(show);
  };
}
}

/**
 * {numer sezonu: liczba odcinków} z listy sezonów TMDb (bez odcinków specjalnych).
 * @param {Array<{season_number:number, episode_count:number}>|undefined} sezony
 * @returns {Record<string, number>}
 */
function liczbyOdcinkowSezonow(sezony) {
  const wynik = {};
  (sezony || []).forEach(s => {
    const nr = parseInt(s && s.season_number, 10);
    const ile = parseInt(s && s.episode_count, 10);
    if (nr > 0 && ile > 0) wynik[String(nr)] = ile;
  });
  return wynik;
}

/**
 * Odświeża metadane wpisu biblioteki (liczba sezonów i odcinków, lista odcinków w sezonach,
 * status emisji) świeżymi szczegółami serialu, które tracker pobiera przy każdym otwarciu.
 *
 * Seriale z importu (TV Time, starsze kopie) nie mają tych pól wcale, a wpisy zapisane
 * starszą wersją mają je niepełne (jeden sezon z dziewięciu) — tracker pokazywał wtedy
 * „Sezon 1 (0/6)”, choć miał już w ręku pełne dane. Serial w emisji dostaje tak nowe sezony.
 * Szczegółom o innym `tmdb_id` niż wpis nie ufamy: to dane innego serialu.
 * @returns {boolean} true, gdy wpis się zmienił
 */
function odswiezMetadaneSerialu(show, detail) {
  const lista = detail && detail.season_ep_counts;
  if (!lista || !Object.keys(lista).length) return false;
  const idWpisu = tmdbIdOf(show.tmdb_id);
  const idSzczegolow = tmdbIdOf(detail.tmdb_id);
  if (idWpisu && idSzczegolow && idWpisu !== idSzczegolow) return false;

  const numerySezonow = Object.keys(lista).map(k => parseInt(k, 10)).filter(n => n > 0);
  const sumaOdcinkow = Object.values(lista).reduce((suma, ile) => suma + (parseInt(ile, 10) || 0), 0);
  const nowe = {
    season_ep_counts: { ...lista },
    total_seasons: Math.max(parseInt(detail.total_seasons, 10) || 0, ...numerySezonow),
    total_episodes: parseInt(detail.total_episodes, 10) || sumaOdcinkow
  };
  if (detail.status) nowe.series_status = detail.status;

  const zmienione = Object.keys(nowe).filter(pole => JSON.stringify(show[pole]) !== JSON.stringify(nowe[pole]));
  if (!zmienione.length) return false;
  Object.assign(show, nowe);
  saveLocalDatabase();
  if (getActiveEnvMode() === "flask") {
    apiFetch(`/api/shows/${encodeURIComponent(show.uuid)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(nowe)
    }).catch(e => console.warn("CineLog: metadane serialu nie zapisały się na serwerze:", e));
  }
  return true;
}

async function fetchTrackerData(show, gen = trackerGen) {
  // Dane trackera online: backend (/episodes_meta + /search_detail) -> fallbacki klienta TMDb/OMDb.
  // Ustawia modułowe currentShowMeta i dogrzewa metadane bieżącego sezonu.
  // gen: po każdym await sprawdzamy, czy tracker nie został przełączony na
  // inny serial — przestarzała odpowiedź nie może nadpisać currentShowMeta
  // ani przerenderować listy odcinków.
  const localTmdbKey = localStorage.getItem("cinelog_tmdb_key") || "";
  const localOmdbKey = localStorage.getItem("cinelog_omdb_key") || localStorage.getItem("cinelog_imdb_key") || "";
  const showYear = show.release_year || (show.release_date ? show.release_date.split("-")[0] : "");
  const tmdbParam = show.tmdb_id ? `&tmdb_id=${show.tmdb_id}` : "";
  const yearParam = showYear ? `&year=${showYear}` : "";
  const posterParam = show.poster_url ? `&poster_url=${encodeURIComponent(show.poster_url)}` : "";
  const detailFetchUrl = `/api/search_detail?title=${encodeURIComponent(show.title)}&type=series&lang=${getUserLanguage()}${tmdbParam}${yearParam}${posterParam}`;
  const metaFetchUrl = `/api/shows/${show.uuid}/episodes_meta?lang=${getUserLanguage()}${tmdbParam}`;

  const [metaRes, detailRes] = await Promise.all([
    apiFetch(metaFetchUrl).catch(() => ({ ok: false })),
    apiFetch(detailFetchUrl).catch(() => ({ ok: false }))
  ]);

  if (gen !== trackerGen) return null;

  if (metaRes && metaRes.ok) {
    const meta = await metaRes.json();
    if (gen !== trackerGen) return null;
    currentShowMeta = meta;
  }

  let detail = null;
  if (detailRes && detailRes.ok) {
    const body = await detailRes.json();
    detail = isRealDetail(body) ? body : null;
  }

  // 1. Direct client-side TMDb TV Show lookup (GitHub Pages / offline mode)
  if (!detail && localTmdbKey) {
    try {
      let resolvedTmdbId = show.tmdb_id;

      // Lookup by IMDb ID if available
      if (!resolvedTmdbId && show.imdb_id) {
        try {
          const findRes = await fetch(`https://api.themoviedb.org/3/find/${encodeURIComponent(show.imdb_id)}?api_key=${encodeURIComponent(localTmdbKey)}&external_source=imdb_id&language=${getUserLanguage()}`);
          if (findRes.ok) {
            const findJson = await findRes.json();
            if (findJson.tv_results && findJson.tv_results.length > 0) {
              resolvedTmdbId = findJson.tv_results[0].id;
              show.tmdb_id = resolvedTmdbId;
            }
          }
        } catch (e) { console.debug("CineLog: szczegóły serialu: TMDb /find po IMDb ID nie odpowiedział", e); }
      }

      // Lookup by Title + Year
      if (!resolvedTmdbId) {
        const cleanTitle = (show.title || "").replace(/\s*\([^)]*\)/g, "").trim();
        const queryParams = new URLSearchParams({
          api_key: localTmdbKey,
          query: cleanTitle,
          language: getUserLanguage(),
          include_adult: "false"
        });
        if (showYear) queryParams.set("first_air_date_year", showYear);

        const searchRes = await fetch(`https://api.themoviedb.org/3/search/tv?${queryParams.toString()}`);
        if (searchRes.ok) {
          const sData = await searchRes.json();
          // Tylko pewne trafienie (tytuł + rok). Pierwszy wynik z wyszukiwania trafiał
          // w inną wersję serialu: opis i obsada były z jednego, a odcinki z drugiego.
          const trafienie = wybierzTrafienieWTmdb(sData.results, show.title, showYear);
          if (trafienie) {
            resolvedTmdbId = trafienie.id;
            show.tmdb_id = resolvedTmdbId;
          }
        }
      }

      if (resolvedTmdbId) {
        const tmdbRes = await fetch(`https://api.themoviedb.org/3/tv/${resolvedTmdbId}?api_key=${encodeURIComponent(localTmdbKey)}&language=${getUserLanguage()}&append_to_response=credits`);
        if (tmdbRes.ok) {
          const tData = await tmdbRes.json();
          let plot = tData.overview || "";
          if (!plot) {
            try {
              const tmdbResEn = await fetch(`https://api.themoviedb.org/3/tv/${resolvedTmdbId}?api_key=${encodeURIComponent(localTmdbKey)}&language=en-US`);
              if (tmdbResEn.ok) {
                const tDataEn = await tmdbResEn.json();
                plot = tDataEn.overview || "";
              }
            } catch (e) { console.debug("CineLog: szczegóły serialu: angielski opis z TMDb niedostępny", e); }
          }

          detail = {
            tmdb_id: tData.id,
            title: tData.name || show.title,
            plot: plot || show.plot || "",
            genre: (tData.genres || []).map(g => g.name).join(", "),
            year: (tData.first_air_date || show.release_year || "").substring(0, 4),
            total_seasons: tData.number_of_seasons || (tData.seasons ? tData.seasons.filter(s => s.season_number > 0).length : 1),
            total_episodes: tData.number_of_episodes || 0,
            // Mianowniki zakładek sezonów; bez nich sezony bez wczytanych odcinków
            // pokazywały zgadywane „obejrzane + 3” (Lioness: 8/11 zamiast 8/8).
            season_ep_counts: liczbyOdcinkowSezonow(tData.seasons),
            status: tData.status,
            vote_average: tData.vote_average,
            poster_url: tData.poster_path ? `https://image.tmdb.org/t/p/w500${tData.poster_path}` : null,
            cast: (tData.credits && tData.credits.cast) ? tData.credits.cast.slice(0, 10).map(c => ({
              id: c.id,
              name: c.name,
              character: c.character,
              profile_url: c.profile_path ? `https://image.tmdb.org/t/p/w185${c.profile_path}` : null
            })) : [],
            directors: (tData.created_by || []).map(c => ({
              id: c.id,
              name: c.name,
              job: "Twórca serialu",
              profile_url: c.profile_path ? `https://image.tmdb.org/t/p/w185${c.profile_path}` : null
            }))
          };

          if (detail.directors.length === 0 && tData.credits && tData.credits.crew) {
            detail.directors = tData.credits.crew.filter(c => c.job === "Director" || c.department === "Directing").slice(0, 3).map(c => ({
              id: c.id,
              name: c.name,
              job: "Reżyser",
              profile_url: c.profile_path ? `https://image.tmdb.org/t/p/w185${c.profile_path}` : null
            }));
          }
        }
      }
    } catch (e) { console.debug("CineLog: szczegóły serialu: angielski opis z TMDb niedostępny", e); }
  }

  // 2. Direct client OMDb fallback
  if ((!detail || !detail.plot) && localOmdbKey) {
    try {
      const cleanTitle = (show.title || "").replace(/\s*\([^)]*\)/g, "").trim();
      const omdbParam = show.imdb_id ? `i=${encodeURIComponent(show.imdb_id)}` : `t=${encodeURIComponent(cleanTitle)}${showYear ? `&y=${showYear}` : ''}&type=series`;
      const omdbRes = await fetch(`https://www.omdbapi.com/?apikey=${encodeURIComponent(localOmdbKey)}&${omdbParam}&plot=full`);
      if (omdbRes.ok) {
        const omdbData = await omdbRes.json();
        if (omdbData.Response === "True") {
          if (!detail) detail = {};
          if (!detail.plot && omdbData.Plot && omdbData.Plot !== "N/A") detail.plot = omdbData.Plot;
          if (!detail.genre && omdbData.Genre && omdbData.Genre !== "N/A") detail.genre = omdbData.Genre;
          if (!detail.year && omdbData.Year && omdbData.Year !== "N/A") detail.year = omdbData.Year;
          if (!detail.vote_average && omdbData.imdbRating && omdbData.imdbRating !== "N/A") {
            detail.vote_average = parseFloat(omdbData.imdbRating);
          }
          if (omdbData.totalSeasons && omdbData.totalSeasons !== "N/A") {
            detail.total_seasons = parseInt(omdbData.totalSeasons, 10);
          }
          if (!detail.cast || detail.cast.length === 0) {
            if (omdbData.Actors && omdbData.Actors !== "N/A") {
              detail.cast = omdbData.Actors.split(",").map(a => ({ name: a.trim(), character: "Aktor", profile_url: null }));
            }
          }
          if (!detail.directors || detail.directors.length === 0) {
            if (omdbData.Director && omdbData.Director !== "N/A") {
              detail.directors = omdbData.Director.split(",").map(d => ({ name: d.trim(), job: "Reżyser", profile_url: null }));
            }
          }
        }
      }
    } catch (e) { console.debug("CineLog: szczegóły serialu: OMDb niedostępny", e); }
  }

  odswiezMetadaneSerialu(show, detail);

  // Direct client fallback for episode metadata if empty
  if (gen !== trackerGen) return null;
  if (Object.keys(currentShowMeta).length === 0 && localTmdbKey && show.tmdb_id) {
    await ensureSeasonMeta(show.tmdb_id, selectedSeason, gen);
  }

  // Sezon w numeracji biblioteki, gdy TMDb scala odcinki podwójne (patrz komentarz funkcji).
  await ensureNumeracjaSezonu(show, selectedSeason, gen);

  if (gen !== trackerGen) return null;
  renderSeasonTabs();
  renderSeasonEpisodes(false);

  return detail;
}

function applyShowDetailToTracker(show, detail) {
  // Aplikuje rozwiązane szczegóły do arkusza trackera (plakat/opis/rok, odznaki TMDb, obsada).
const detailImg = document.getElementById("m3-show-detail-img");
const detailMeta = document.getElementById("m3-show-detail-meta");
const detailPlot = document.getElementById("m3-show-detail-plot");
const showBadgesRow = document.getElementById("m3-ep-show-badges-row");
  if (detail) {
    if (detail.poster_url && (!show.poster_url || show.poster_url.includes("amazon") || show.poster_url.includes("favicon"))) {
      show.poster_url = detail.poster_url;
      if (detailImg) {
        detailImg.src = detail.poster_url;
        detailImg.style.display = "block";
      }
    }
    if (detailMeta) {
      detailMeta.innerText = `${detail.year || ''} • ${detail.genre || 'Serial telewizyjny'}`;
    }
    if (detailPlot) {
      detailPlot.innerText = detail.plot || show.plot || "Brak opisu.";
    }

    if (showBadgesRow) {
      showBadgesRow.innerHTML = "";
      if (show.status === "watched") {
        showBadgesRow.innerHTML += `<span class="m3-meta-badge" style="background: var(--md-sys-color-success-container); color: var(--md-sys-color-success); border: 1px solid transparent; font-weight: 700;"><span class="material-symbols-rounded" style="font-size: 13px;">task_alt</span> Ukończony</span>`;
      } else if (show.caught_up) {
        showBadgesRow.innerHTML += `<span class="m3-meta-badge" style="background: var(--md-sys-color-info-container); color: var(--md-sys-color-info); border: 1px solid transparent; font-weight: 700;"><span class="material-symbols-rounded" style="font-size: 13px;">schedule</span> Na bieżąco</span>`;
      }

      if (detail.year) {
        showBadgesRow.innerHTML += `<span class="m3-meta-badge"><span class="material-symbols-rounded" style="font-size: 13px;">calendar_today</span> ${detail.year}</span>`;
      }
      if (detail.total_seasons) {
        const sCount = detail.total_seasons;
        const sWord = sCount === 1 ? 'Sezon' : (sCount < 5 ? 'Sezony' : 'Sezonów');
        showBadgesRow.innerHTML += `<span class="m3-meta-badge"><span class="material-symbols-rounded" style="font-size: 13px;">video_library</span> ${sCount} ${sWord}</span>`;
      }
      if (detail.vote_average && detail.vote_average > 0) {
        showBadgesRow.innerHTML += `<span class="m3-meta-badge tmdb-score"><span class="material-symbols-rounded" style="font-size: 13px;">star</span> ${detail.vote_average.toFixed(1)}</span>`;
      }
      if (detail.genre) {
        const firstGenre = detail.genre.split(",")[0].trim();
        showBadgesRow.innerHTML += `<span class="m3-meta-badge highlight">${firstGenre}</span>`;
      }
      if (show.watched_count) {
        showBadgesRow.innerHTML += `<span class="m3-meta-badge"><span class="material-symbols-rounded" style="font-size: 13px;">check_circle</span> ${show.watched_count} odc.</span>`;
      }
      if (detail.status === "Ended" || detail.status === "Canceled" || show.series_status === "Ended") {
        showBadgesRow.innerHTML += `<span class="m3-meta-badge" style="opacity: 0.85;"><span class="material-symbols-rounded" style="font-size: 12px;">flag</span> Zakończony</span>`;
      } else if (detail.status === "Returning Series" || show.in_production) {
        showBadgesRow.innerHTML += `<span class="m3-meta-badge" style="opacity: 0.85;"><span class="material-symbols-rounded" style="font-size: 12px;">autorenew</span> W produkcji</span>`;
      }
    }

    const showCastSec = document.getElementById("m3-show-cast-section");
    if (showCastSec) {
      if (detail.cast && detail.cast.length > 0) {
        renderCastRail("m3-show-cast-rail", detail.cast, detail.directors);
        showCastSec.style.display = "block";
      } else {
        showCastSec.style.display = "none";
      }
    }
  } else {
    if (detailPlot) {
      detailPlot.innerText = show.plot || "Brak opisu.";
    }
  }
}

async function ensureSeasonMeta(tmdbId, seasonNum, gen = trackerGen) {
  if (!tmdbId || !seasonNum) return;
  const localKey = localStorage.getItem("cinelog_tmdb_key");
  if (!localKey) return;
  try {
    const url = `https://api.themoviedb.org/3/tv/${tmdbId}/season/${seasonNum}?api_key=${localKey}&language=${getUserLanguage()}`;
    const res = await fetch(url);
    if (gen !== trackerGen) return; // tracker przełączony na inny serial
    if (!res.ok) return;
    const data = await res.json();
    if (gen !== trackerGen) return;
    (data.episodes || []).forEach(ep => {
      const eNum = ep.episode_number;
      if (eNum !== undefined) {
        const key = `${seasonNum}_${eNum}`;
        const still = ep.still_path ? `https://image.tmdb.org/t/p/w300${ep.still_path}` : null;
        currentShowMeta[key] = {
          season: seasonNum,
          episode: eNum,
          name: ep.name || `Odcinek ${eNum}`,
          airdate: ep.air_date,
          runtime: ep.runtime,
          summary: ep.overview || "",
          image: still
        };
      }
    });
  } catch (e) { console.debug("CineLog: tracker: odcinki sezonu z TMDb niedostępne", e); }
}

/**
 * Gdy biblioteka ma w sezonie więcej odcinków niż TMDb (odcinki podwójne liczone
 * jako dwa — TVDB/TVmaze/Filmweb, a tak numeruje import z TVTime), przestawiamy
 * sezon na numerację biblioteki: listę bierzemy z TVmaze, a polskie nazwy i opisy
 * — z odcinka TMDb dopasowanego po nazwie. Bez tego obejrzane odcinki trafiają na
 * cudze wiersze (The Office s5: przesunięcie o 1 od 3. odcinka, o 2 od 16.), a
 * wiersze spoza TMDb nie mają opisu. Gdy dopasowanie nie jest pewne — nie ruszamy.
 */
async function ensureNumeracjaSezonu(show, seasonNum, gen = trackerGen) {
  const wpisy = (show.episodes_watched || []).filter(ep => ep.season === seasonNum);
  if (!wpisy.length) return;

  const maxWpis = Math.max(...wpisy.map(ep => ep.episode));
  const kluczeTmd = Object.keys(currentShowMeta).filter(k => parseInt(k.split("_")[0], 10) === seasonNum);
  if (maxWpis <= kluczeTmd.length) return; // numeracje zgodne — nic do roboty

  const lokalnyKlucz = localStorage.getItem("cinelog_tmdb_key");
  if (!lokalnyKlucz || !show.tmdb_id) return;

  if (!numeracjaTvmaze) {
    numeracjaTvmaze = await pobierzKolejnoscTvmaze(show.title);
  }
  if (gen !== trackerGen) return;
  if (!numeracjaTvmaze) return;

  const odcinkiTvmaze = numeracjaTvmaze.get(seasonNum) || [];
  if (odcinkiTvmaze.length < maxWpis) return; // TVmaze nie potwierdza numeracji biblioteki

  // Angielskie nazwy TMDb: polskie są tłumaczone, więc po nich nie dopasujemy.
  let odcinkiTmdEn = [];
  try {
    const url = `https://api.themoviedb.org/3/tv/${show.tmdb_id}/season/${seasonNum}?api_key=${lokalnyKlucz}&language=en-US`;
    const res = await fetch(url);
    if (gen !== trackerGen) return;
    if (!res.ok) return;
    odcinkiTmdEn = (await res.json()).episodes || [];
  } catch (e) {
    return;
  }
  if (gen !== trackerGen) return;

  const { mapa, kompletne } = zbudujMapeOdcinkow(odcinkiTvmaze, odcinkiTmdEn);
  if (!kompletne) return; // brak pewnego dopasowania — zostajemy przy TMDb

  // Liczymy, ile odcinków TVmaze wskazuje na ten sam odcinek TMDb (połowy jednego).
  const ileNaTmd = new Map();
  mapa.forEach(nrTmd => ileNaTmd.set(nrTmd, (ileNaTmd.get(nrTmd) || 0) + 1));

  // Nazwy i opisy TMDb czytamy ze stanu sprzed przepisania kluczy — inaczej odcinek
  // 3 czytałby wpis „5_2” już nadpisany danymi odcinka 2 (kolejność pętli niżej).
  const metaTmd = { ...currentShowMeta };

  odcinkiTvmaze.forEach(odc => {
    const nrTmd = mapa.get(odc.number);
    const zTmd = nrTmd !== undefined ? metaTmd[`${seasonNum}_${nrTmd}`] : null;
    // TMDb dla części odcinków nie ma przetłumaczonej nazwy („Odcinek 25”) — wtedy
    // lepsza jest nazwa z TVmaze niż zaślepka.
    const tmdUzyteczny = zTmd && zTmd.name && !/^Odcinek \d+$/.test(zTmd.name);
    const czesc = ileNaTmd.get(nrTmd) > 1 ? numerCzesci(odc.name) : 0;
    const nazwaBazowa = tmdUzyteczny ? zTmd.name : odc.name;
    currentShowMeta[`${seasonNum}_${odc.number}`] = {
      season: seasonNum,
      episode: odc.number,
      // Polskie dane TMDb dla tego samego odcinka; bez dopasowania — dane TVmaze.
      name: czesc ? `${nazwaBazowa} — część ${czesc}` : nazwaBazowa,
      airdate: (zTmd && zTmd.airdate) || odc.airdate,
      runtime: (zTmd && zTmd.runtime) || odc.runtime,
      summary: (zTmd && zTmd.summary) || odc.summary,
      image: (zTmd && zTmd.image) || odc.image,
    };
  });

  sezonyWNumeracjiBiblioteki.add(seasonNum);
}

/**
 * Jedno źródło prawdy dla wyświetlania sezonu: licznik badge'u "(x/y)"
 * i zakres renderowanych wierszy muszą się zgadzać (wcześniej dwie kopie
 * logiki z różnym traktowaniem ep0 i rozszerzenia klienta +3).
 */
function getSeasonDisplayInfo(seasonNum) {
  const watchedSet = new Set();
  (selectedShow.episodes_watched || []).forEach(ep => {
    if (ep.season === seasonNum) watchedSet.add(ep.episode);
  });

  const hasEp0 = watchedSet.has(0) || Boolean(currentShowMeta[`${seasonNum}_0`]);

  let maxEpInSeason = 0;
  Object.keys(currentShowMeta).forEach(key => {
    const parts = key.split("_");
    if (parseInt(parts[0], 10) === seasonNum) {
      const epN = parseInt(parts[1], 10);
      if (epN > maxEpInSeason) maxEpInSeason = epN;
    }
  });

  // Liczbę wierszy wyznacza lista odcinków, nie najwyższy numer wpisu w bibliotece:
  // biblioteki (TVDB/TVmaze/Filmweb, a więc i import z TVTime) liczą odcinki
  // podwójne jako dwa. Gdy TMDb ma ich mniej, sezon jest przestawiony na numerację
  // biblioteki (ensureNumeracjaSezonu) — wtedy wierszy jest tyle, ile w tej
  // numeracji, a obejrzane wpisy pasują do nich 1:1.
  const odcinkiBiblioteki = sezonyWNumeracjiBiblioteki.has(seasonNum) && numeracjaTvmaze
    ? numeracjaTvmaze.get(seasonNum) || []
    : [];

  const liczbaZeWpisow = watchedSet.size > 0 ? Math.max(...watchedSet) : 0;
  // Lista odcinków sezonu z metadanych serialu (TMDb, zapisana przy dodawaniu):
  // bez niej świeżo dodany serial pokazywał jeden wiersz na sezon, choć sezon ma
  // np. 23 odcinki — i nie dało się odhaczać kolejnych odcinków.
  const liczbaZListySezonu = parseInt((selectedShow.season_ep_counts || {})[String(seasonNum)], 10);
  let epCountToRender = odcinkiBiblioteki.length
    ? odcinkiBiblioteki.length
    : (maxEpInSeason > 0
      ? maxEpInSeason
      : (Number.isFinite(liczbaZListySezonu) && liczbaZListySezonu > 0
        ? liczbaZListySezonu
        : Math.max(liczbaZeWpisow, 1)));
  const sezonBiezacy = seasonNum >= (selectedShow.latest_season || 1);
  if (sezonBiezacy && !odcinkiBiblioteki.length && !maxEpInSeason && !Number.isFinite(liczbaZListySezonu) && !state.backendAvailable) {
    // Tryb klienta bez metadanych TMDb: w bieżącym sezonie pokaż kilka kolejnych
    // odcinków, żeby dało się klikać w przód. Wcześniejszych sezonów nie zgadujemy —
    // obejrzane w całości pokazywały „8/11”.
    epCountToRender = Math.max(liczbaZeWpisow + 3, 1);
  }

  // Wpisy poza listą odcinków zdarzają się tylko wtedy, gdy nie udało się ustalić
  // numeracji biblioteki — wtedy ich nie renderujemy, ale mówimy o nich pod listą.
  const wpisySpozaListy = odcinkiBiblioteki.length
    ? []
    : [...watchedSet].filter(nr => nr > epCountToRender && nr !== 0).sort((a, b) => a - b);
  const watchedInSeason = [...watchedSet].filter(nr => nr <= epCountToRender).length;

  // mianownik badge'u = liczba renderowanych wierszy (0..N przy ep0, inaczej 1..N)
  const totalEps = Math.max(epCountToRender + (hasEp0 ? 1 : 0), watchedInSeason);
  return { watchedSet, hasEp0, epCountToRender, watchedInSeason, totalEps, wpisySpozaListy };
}

function renderSeasonTabs() {
  const tabsContainer = document.getElementById("m3-season-tabs");
  if (!tabsContainer || !selectedShow) return;
  tabsContainer.innerHTML = "";

  const latestSeason = selectedShow.latest_season || 1;

  // Liczba zakładek sezonów musi brać pod uwagę metadane serialu — bez tego świeżo
  // dodany serial pokazywał jeden sezon (z ostatnio obejrzanego odcinka), choć
  // w metadanych jest ich 9. Metadane odcinków (currentShowMeta) to ostatni
  // krok, bo dla nowo dodanego serialu bywają jeszcze nie wczytane.
  const zadeklarowaneSezony = parseInt(selectedShow.total_seasons, 10) || 0;
  const sezonyZListyOdcinkow = Object.keys(selectedShow.season_ep_counts || {})
    .map(k => parseInt(k, 10))
    .filter(n => n > 0);

  let totalSeasons = Math.max(latestSeason, zadeklarowaneSezony, ...sezonyZListyOdcinkow, 1);
  Object.keys(currentShowMeta).forEach(key => {
    const sNum = parseInt(key.split("_")[0]);
    if (sNum > totalSeasons) totalSeasons = sNum;
  });

  for (let s = 1; s <= totalSeasons; s++) {
    const info = getSeasonDisplayInfo(s);

    const tabBtn = document.createElement("button");
    const ukonczony = info.watchedInSeason > 0 && info.watchedInSeason >= info.totalEps;
    tabBtn.className = `m3-season-tab ${s === selectedSeason ? 'active' : ''} ${ukonczony ? 'complete' : ''}`;
    tabBtn.id = `tab-season-${s}`;
    tabBtn.innerHTML = `
      ${ukonczony ? '<span class="material-symbols-rounded" aria-hidden="true">check</span>' : ''}
      <span>Sezon ${s}</span>
      <span class="m3-season-tab-badge">(${info.watchedInSeason}/${info.totalEps})</span>
    `;

    tabBtn.addEventListener("click", async () => {
      const gen = trackerGen;
      selectedSeason = s;
      document.querySelectorAll(".m3-season-tab").forEach(t => t.classList.remove("active"));
      tabBtn.classList.add("active");
      renderSeasonEpisodes(true);

      const tid = selectedShow.tmdb_id;
      if (tid && !currentShowMeta[`${s}_1`]) {
        await ensureSeasonMeta(tid, s);
        if (gen !== trackerGen) return; // w międzyczasie otwarto inny serial
        renderSeasonEpisodes(false);
      }
      // Ten sam sezon może wymagać numeracji biblioteki (odcinki podwójne w TMDb).
      await ensureNumeracjaSezonu(selectedShow, s, gen);
      if (gen !== trackerGen) return;
      renderSeasonTabs();
      renderSeasonEpisodes(false);
    });

    tabsContainer.appendChild(tabBtn);
  }

  setTimeout(() => {
    const activeTab = document.getElementById(`tab-season-${selectedSeason}`);
    if (activeTab) {
      activeTab.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    }
  }, 100);
}

const czyObejrzany = (sezon, odcinek) => (selectedShow.episodes_watched || []).some(ep => ep.season === sezon && ep.episode === odcinek);

const odcinkiDo = (sezon, ostatni) => Array.from({ length: Math.max(ostatni, 0) }, (_, i) => ({ season: sezon, episode: i + 1 }));

/**
 * Liczba odcinków sezonu z najlepszego dostępnego źródła: numeracja biblioteki, a bez niej
 * najwyższa z: metadane, licznik z importu (season_ep_counts), najwyższy obejrzany odcinek.
 * Sztywna „10” tworzyła fantomowe odcinki E9/E10 w sezonach 8-odcinkowych.
 */
function dlugoscSezonu(sezon) {
  const wBibliotece = sezonyWNumeracjiBiblioteki.has(sezon) && numeracjaTvmaze ? (numeracjaTvmaze.get(sezon) || []).length : 0;
  if (wBibliotece) return wBibliotece;
  const zMetadanych = Object.keys(currentShowMeta).map(klucz => klucz.split("_").map(Number)).filter(([nr]) => nr === sezon).map(([, odcinek]) => odcinek);
  const zObejrzanych = (selectedShow.episodes_watched || []).filter(ep => ep.season === sezon).map(ep => ep.episode);
  const zImportu = parseInt((selectedShow.season_ep_counts || {})[sezon], 10) || 0;
  return Math.max(1, zImportu, ...zMetadanych, ...zObejrzanych); // bez danych o sezonie: tylko odcinek 1
}

const odcinkiWczesniejszychSezonow = (sezon) => Array.from({ length: Math.max(sezon - 1, 0) }, (_, i) => odcinkiDo(i + 1, dlugoscSezonu(i + 1))).flat();

/**
 * Czy zaznaczenie odcinka coś przeskakuje, czyli czy odcinek tuż przed nim jest nieobejrzany.
 * Starsze braki nie liczą się: kto ogląda od trzeciego sezonu, nie jest pytany przy każdym odcinku.
 */
function przeskakujeOdcinki(sezon, odcinek) {
  if (odcinek > 1) return !czyObejrzany(sezon, odcinek - 1);
  return sezon > 1 && !czyObejrzany(sezon - 1, dlugoscSezonu(sezon - 1));
}

function renderSeasonEpisodes(shouldScroll = true) {
  const container = document.getElementById("m3-episodes-list");
  if (!container || !selectedShow) return;
  container.innerHTML = "";

  const latestSeason = selectedShow.latest_season || 1;
  const latestEpisode = selectedShow.latest_episode || 0;

  const info = getSeasonDisplayInfo(selectedSeason);
  const watchedInThisSeason = info.watchedSet;
  const hasEp0 = info.hasEp0;
  const epCountToRender = info.epCountToRender;

  const postepSezonu = document.getElementById("m3-season-progress");
  if (postepSezonu) {
    const caly = info.watchedInSeason > 0 && info.watchedInSeason >= info.totalEps;
    const opis = caly ? `Sezon ${selectedSeason} ukończony` : `Sezon ${selectedSeason}: obejrzane ${info.watchedInSeason} z ${info.totalEps}`;
    postepSezonu.innerHTML = `<span>${opis}</span>${falistyPostep((info.watchedInSeason / info.totalEps) * 100, opis)}`;
  }

  const startEp = hasEp0 ? 0 : 1;

  let targetElementId = null;

  for (let e = startEp; e <= epCountToRender; e++) {
    const metaKey = `${selectedSeason}_${e}`;
    const epMeta = currentShowMeta[metaKey];
    const isWatched = watchedInThisSeason.has(e);

    const epTitle = epMeta && epMeta.name ? escapeHtml(epMeta.name) : (e === 0 ? "Odcinek specjalny / Prolog" : `Odcinek ${e}`);
    const epMetaInfo = epMeta && epMeta.airdate ? `${epMeta.airdate}${epMeta.runtime ? ' • ' + epMeta.runtime + ' min' : ''}` : `S${selectedSeason < 10 ? '0' + selectedSeason : selectedSeason}E${e < 10 ? '0' + e : e}`;
    const epSummary = epMeta && epMeta.summary ? epMeta.summary : "";

    const epId = `ep-${selectedSeason}-${e}`;
    const isLatestTarget = (selectedSeason === latestSeason && e === latestEpisode);
    if (isLatestTarget) {
      targetElementId = epId;
    }

    const epRow = document.createElement("div");
    epRow.id = epId;
    epRow.className = `m3-ep-item ${isWatched ? 'watched' : ''} ${isLatestTarget ? 'highlight-target' : ''}`;
    
    let summaryHtml = "";
    if (epSummary) {
      const isLong = epSummary.length > 125;
      const safeSummary = escapeHtml(epSummary);
      if (isLong) {
        summaryHtml = `
          <div class="m3-ep-desc" id="desc-${epId}" title="Kliknij, aby rozwinąć pełny opis">${safeSummary}</div>
          <button type="button" class="m3-ep-desc-toggle" data-target="desc-${epId}">
            <span>Rozwiń</span>
            <span class="material-symbols-rounded" style="font-size: 14px;">expand_more</span>
          </button>
        `;
      } else {
        summaryHtml = `
          <div class="m3-ep-desc short">${safeSummary}</div>
        `;
      }
    }

    epRow.innerHTML = `
      <button type="button" class="m3-icon-btn m3-ep-check" role="checkbox" aria-checked="${isWatched}" aria-label="Odcinek ${e} obejrzany">
        <span class="material-symbols-rounded ${isWatched ? 'filled' : ''}" aria-hidden="true">${isWatched ? 'check_box' : 'check_box_outline_blank'}</span>
      </button>
      <div class="m3-ep-body">
        <div class="m3-ep-title">${e}. ${epTitle}</div>
        <div class="m3-ep-info">${epMetaInfo}</div>
        ${summaryHtml}
      </div>
    `;

    epRow.addEventListener("click", (evt) => {
      if (evt.target.closest(".m3-ep-desc-toggle") || evt.target.closest(".m3-ep-desc")) {
        return;
      }

      if (!isWatched && przeskakujeOdcinki(selectedSeason, e)) {
        const wTymSezonie = odcinkiDo(selectedSeason, e);
        const wczesniejszeSezony = odcinkiWczesniejszychSezonow(selectedSeason);
        askBatchConfirmation({
          message: `Zaznaczyłeś odcinek ${e} (Sezon ${selectedSeason}). Jak chcesz oznaczyć postęp oglądania?`,
          season: selectedSeason,
          episode: e,
          brakiWczesniej: wczesniejszeSezony.some(o => !czyObejrzany(o.season, o.episode)),
          onAllSeasons: () => batchMarkEpisodes(selectedShow.uuid, [...wczesniejszeSezony, ...wTymSezonie]),
          onThisSeason: () => batchMarkEpisodes(selectedShow.uuid, wTymSezonie),
          onSingle: () => toggleEpisodeWatch(selectedSeason, e)
        });
        return;
      }

      toggleEpisodeWatch(selectedSeason, e);
    });

    const descToggle = epRow.querySelector(".m3-ep-desc-toggle");
    const targetDesc = epRow.querySelector(".m3-ep-desc:not(.short)");

    const toggleExpansion = (evt) => {
      if (evt) evt.stopPropagation();
      if (targetDesc) {
        const isExp = targetDesc.classList.toggle("expanded");
        if (descToggle) {
          descToggle.innerHTML = isExp 
            ? `<span>Zwiń</span><span class="material-symbols-rounded" style="font-size: 14px;">expand_less</span>`
            : `<span>Rozwiń</span><span class="material-symbols-rounded" style="font-size: 14px;">expand_more</span>`;
        }
      }
    };

    if (descToggle) descToggle.addEventListener("click", toggleExpansion);
    if (targetDesc) targetDesc.addEventListener("click", toggleExpansion);

    container.appendChild(epRow);
  }

  if (info.wpisySpozaListy.length) {
    // Widoczna informacja zamiast pustych wierszy: to wpisy z importu w starej
    // numeracji (odcinki podwójne liczone jako dwa), nie brakujące opisy.
    const nota = document.createElement("div");
    nota.className = "m3-ep-extra-note";
    nota.style.cssText = "margin: 10px 4px 4px; font-size: 0.75rem; color: var(--md-sys-color-on-surface-variant);";
    nota.textContent = `Nie udało się ustalić numeracji odcinków dla tego sezonu, więc ${info.wpisySpozaListy.length} wpis(y) z biblioteki (odc. ${info.wpisySpozaListy.join(", ")}) nie ma tu swojego wiersza. Odśwież widok, żeby spróbować ponownie.`;
    container.appendChild(nota);
  }

  if (shouldScroll && targetElementId) {
    setTimeout(() => {
      const targetEl = document.getElementById(targetElementId);
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 150);
  }
}

// --- Lokalny zapis odcinków (tryb klienta / GitHub Pages / offline) ---
// Odpowiednik logiki backendu z routes/shows.py: mutuje listę episodes_watched
// i przelicza watched_count / latest_progress / latest_season / latest_episode
// (wspólny helper recalculateShowProgress w state.js).

function persistLocalEpisodes(show, mutateEps) {
  const eps = show.episodes_watched ? [...show.episodes_watched] : [];
  mutateEps(eps);
  show.episodes_watched = eps;
  // Przeliczenie watched_count / latest_* w jednym miejscu (state.js).
  return recalculateShowProgress(show);
}

function refreshTrackerAfterEpisodeUpdate(updated) {
  const idx = state.shows.findIndex(s => s.uuid === updated.uuid);
  if (idx !== -1) state.shows[idx] = updated;

  // Odcinek można odhaczyć też z „Oglądaj dalej”, gdy okno odcinków jest zamknięte albo pokazuje inny serial.
  if (selectedShow && selectedShow.uuid === updated.uuid) odswiezOknoOdcinkow(updated);
  updateStats();
  renderShows();
  saveLocalDatabase();
}

function odswiezOknoOdcinkow(updated) {
  selectedShow = updated;
  const progressText = updated.latest_progress ? `Postęp: ${updated.latest_progress} (${ileOdcinkow(updated.watched_count)})` : "Brak obejrzanych odcinków";
  const metaEl = document.getElementById("m3-ep-show-meta");
  if (metaEl) metaEl.innerText = progressText;

  renderSeasonTabs();
  renderSeasonEpisodes(false);
}

/**
 * Ustawia odcinek jako obejrzany albo nie, niezależnie od otwartego okna odcinków.
 * @returns {Promise<boolean>} false, gdy zapis się nie udał
 */
export async function ustawObejrzenieOdcinka(uuid, season, episode, obejrzany) {
  const show = (state.shows || []).find(s => s && s.uuid === uuid);
  if (!show) return false;
  const jest = (show.episodes_watched || []).some(e => e.season === season && e.episode === episode);
  return jest === obejrzany || toggleEpisodeWatch(season, episode, show);
}

async function toggleEpisodeWatch(season, episode, show = selectedShow) {
  if (!show) return false;

  if (!bibliotekaNaSerwerze()) {
    persistLocalEpisodes(show, (eps) => {
      const idx = eps.findIndex(e => e.season === season && e.episode === episode);
      if (idx !== -1) {
        eps.splice(idx, 1);
      } else {
        eps.push({
          episode_id: generateUUID(),
          season: season,
          episode: episode,
          created_at: localTimestamp()
        });
      }
    });
    refreshTrackerAfterEpisodeUpdate(show);
    return true;
  }

  try {
    const res = await apiFetch(`/api/shows/${show.uuid}/episodes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ season, episode })
    });
    refreshTrackerAfterEpisodeUpdate(await res.json());
    return true;
  } catch(e){
    console.warn("Zapis odcinka nieudany:", e);
    return false;
  }
}

async function batchMarkEpisodes(showUuid, episodesList) {
  if (!bibliotekaNaSerwerze()) {
    const show = state.shows.find(s => s && s.uuid === showUuid) || selectedShow;
    if (!show) return;
    persistLocalEpisodes(show, (eps) => {
      const existing = new Set(eps.map(e => `${e.season}_${e.episode}`));
      episodesList.forEach(item => {
        const sNum = parseInt(item.season, 10) || 0;
        const eNum = parseInt(item.episode, 10) || 0;
        const key = `${sNum}_${eNum}`;
        if (!existing.has(key)) {
          eps.push({
            episode_id: generateUUID(),
            season: sNum,
            episode: eNum,
            created_at: localTimestamp()
          });
          existing.add(key);
        }
      });
    });
    refreshTrackerAfterEpisodeUpdate(show);
    return;
  }

  try {
    const res = await apiFetch(`/api/shows/${showUuid}/batch_episodes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ episodes: episodesList })
    });
    if (res.ok) {
      const updated = await res.json();
      refreshTrackerAfterEpisodeUpdate(updated);

      // Po zapisie wsadowym dociągamy postęp z backendu (jedno źródło prawdy).
      if (await syncShowsCompletion({ force: true })) {
        renderShows();
        updateStats();
      }
    } else {
      console.warn(`Zapis wsadowy nieudany (HTTP ${res.status}) dla ${showUuid}`);
    }
  } catch(e){
    // Zapis padł (sieć / backend): mówimy o tym wprost, a nie tylko w konsoli.
    showToastNotification("Nie udało się zapisać odcinków na serwerze.", "error");
  }
}

function askBatchConfirmation({ message, season, episode, brakiWczesniej, onAllSeasons, onThisSeason, onSingle }) {
  const modal = document.getElementById("m3-smart-batch-modal");
  if (!modal) return;

  const msgEl = document.getElementById("m3-smart-batch-msg");
  const btnAllSeasons = document.getElementById("m3-btn-batch-all-seasons");
  const btnThisSeason = document.getElementById("m3-btn-batch-this-season");
  const btnOnly = document.getElementById("m3-btn-batch-only");
  const btnCancel = document.getElementById("m3-btn-batch-cancel");

  const textAllSeasons = document.getElementById("m3-btn-batch-all-seasons-text");
  const textThisSeason = document.getElementById("m3-btn-batch-this-season-text");

  if (msgEl) msgEl.innerText = message;

  if (btnAllSeasons) {
    if (brakiWczesniej) {
      btnAllSeasons.style.display = "flex";
      if (textAllSeasons) textAllSeasons.innerText = `Wszystkie poprzednie sezony (1–${season - 1}) + Sezon ${season} (1–${episode})`;
    } else {
      btnAllSeasons.style.display = "none";
    }
  }

  if (btnThisSeason) {
    if (episode > 1) {
      btnThisSeason.style.display = "flex";
      if (textThisSeason) textThisSeason.innerText = brakiWczesniej ? `Tylko w Sezonie ${season} (Odcinki 1–${episode})` : `Wszystkie poprzednie odcinki (1–${episode})`;
    } else {
      btnThisSeason.style.display = "none";
    }
  }

  modal.classList.add("active");

  const cleanup = () => {
    modal.classList.remove("active");
    if (btnAllSeasons) btnAllSeasons.onclick = null;
    if (btnThisSeason) btnThisSeason.onclick = null;
    if (btnOnly) btnOnly.onclick = null;
    if (btnCancel) btnCancel.onclick = null;
  };

  if (btnAllSeasons) {
    btnAllSeasons.onclick = () => {
      cleanup();
      if (onAllSeasons) onAllSeasons();
    };
  }

  if (btnThisSeason) {
    btnThisSeason.onclick = () => {
      cleanup();
      if (onThisSeason) onThisSeason();
    };
  }

  if (btnOnly) {
    btnOnly.onclick = () => {
      cleanup();
      if (onSingle) onSingle();
    };
  }

  if (btnCancel) {
    btnCancel.onclick = () => {
      cleanup();
    };
  }
}

/**
 * Przełącza „ulubione" serialu: biblioteka w pamięci, zapis lokalny, serwer (tryb Flask).
 * @param {string} uuid
 * @param {boolean} currentFav stan sprzed kliknięcia
 * @param {object} [widok] obiekt pokazywany w arkuszu, gdy nie jest wpisem biblioteki (dostaje ten sam stan)
 */
async function toggleShowFavorite(uuid, currentFav, widok = null) {
  const nextFav = !currentFav;
  const found = state.shows.find(s => s.uuid === uuid || s.id === uuid || String(s.tmdb_id) === String(uuid));
  const ustaw = (wartosc) => {
    if (found) found.is_favorite = wartosc;
    if (widok && widok !== found) widok.is_favorite = wartosc;
  };
  ustaw(nextFav);
  renderShows();
  updateStats();
  saveLocalDatabase();

  if (window.location.protocol !== "file:" && !window.location.hostname.includes("github.io")) {
    try {
      await apiFetch(`/api/shows/${encodeURIComponent(uuid)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_favorite: nextFav })
      });
    } catch (e) {
      if (getActiveEnvMode() === "flask") {
        // Backend istnieje, a zapisu nie przyjął: cofamy optymistyczną zmianę,
        // żeby UI nie pokazywało stanu, którego serwer nie ma.
        ustaw(currentFav);
        renderShows();
        updateStats();
        saveLocalDatabase();
        showToastNotification("Nie udało się zapisać zmiany na serwerze.", "error");
      } else {
        // Tryb klienta / demo (brak backendu, GitHub Pages, offline): zmiana została
        // zapisana lokalnie i taka ma zostać — to normalny tryb pracy, nie błąd.
        console.warn("Zapis ulubionych serialu nieudany (sieć):", e);
      }
    }
  }
}

async function deleteShow(itemOrUuid) {
  const isObj = typeof itemOrUuid === "object" && itemOrUuid !== null;
  const targetUuid = isObj ? itemOrUuid.uuid : itemOrUuid;
  const targetId = isObj ? itemOrUuid.id : itemOrUuid;
  const targetTmdb = isObj ? itemOrUuid.tmdb_id : null;

  const usuwane = state.shows.filter(s => pozycjaDoUsuniecia(s, itemOrUuid));
  state.shows = state.shows.filter(s => !usuwane.includes(s));
  // Ślad po usunięciu jedzie na Dysk: bez niego pozycja wracała z drugiego urządzenia.
  if (trybBazyWPamieci() === "client") usuwane.forEach(s => oznaczUsuniecie(s, "show"));

  saveLocalDatabase();
  syncWindowAliases();
  updateStats();
  renderShows();

  const sheet = document.getElementById("m3-sheet-episodes");
  if (sheet) sheet.classList.remove("active");

  showToastNotification("Serial został usunięty z biblioteki.", "info");

  const backendId = targetUuid || targetId || targetTmdb;
  // Tylko biblioteka serwera jest usuwana na serwerze. W trybie klienta nieudane usunięcie
  // „odświeżało listę z serwera”, czyli podmieniało bibliotekę użytkownika cudzą.
  if (backendId && trybBazyWPamieci() === "flask") {
    try {
      await apiFetch(`/api/shows/${encodeURIComponent(backendId)}`, { method: "DELETE" });
    } catch (err) {
      // Usunięcie na serwerze nie powiodło się: odświeżamy listę z backendu,
      // żeby lokalny stan nie udawał, że zapis się udał.
      showToastNotification("Nie udało się usunąć serialu na serwerze. Odświeżam listę.", "error");
      try {
        const res = await apiFetch("/api/shows");
        state.shows = await res.json();
        saveLocalDatabase(true);
        updateStats();
        renderShows();
      } catch (refreshErr) { console.warn("CineLog: nie udało się odświeżyć listy seriali z serwera", refreshErr); }
    }
  }
}

function openShowRematchPicker(show) {
  openRematchPicker(show, "series");
}

let seriesConversations = {};

function appendSeriesUserBubble(outputEl, queryText) {
  const userBubble = document.createElement("div");
  userBubble.style.cssText = "align-self: flex-end; max-width: 85%; background: var(--md-sys-color-primary-container); color: var(--md-sys-color-on-primary-container); padding: 8px 12px; border-radius: 14px 14px 4px 14px; font-size: 0.82rem; font-weight: 500; margin-bottom: 8px; word-break: break-word;";
  userBubble.innerText = queryText;
  outputEl.appendChild(userBubble);
}

function buildSeriesAssistantBubble(outputEl) {
  const msgId = "series-ai-msg-" + Date.now();
  const assistantBubble = document.createElement("div");
  assistantBubble.style.cssText = "align-self: flex-start; width: 100%; background: var(--md-sys-color-surface-container-high); border: 1px solid var(--md-sys-color-outline-variant); border-radius: 14px 14px 14px 4px; padding: 12px; font-size: 0.82rem; line-height: 1.5; color: var(--md-sys-color-on-surface); margin-bottom: 12px; display: flex; flex-direction: column; gap: 6px;";

  assistantBubble.innerHTML = `
    <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--md-sys-color-outline-variant); padding-bottom: 4px;">
      <div style="display: flex; align-items: center; gap: 6px; font-weight: 700; color: var(--md-sys-color-primary);">
        <span class="material-symbols-rounded" style="font-size: 16px;">auto_awesome</span>
        <span>Asystent Serialu</span>
      </div>
      <div style="display: flex; align-items: center; gap: 6px;">
        <button type="button" class="m3-chip" id="collapse-${msgId}" style="display: inline-flex; align-items: center;" title="Rozwiń / Zwiń tekst">
          <span class="material-symbols-rounded" id="collapse-icon-${msgId}" style="font-size: 13px;">unfold_more</span>
          <span id="collapse-text-${msgId}">Rozwiń</span>
        </button>
        <button type="button" class="m3-chip" id="copy-${msgId}" style="display: inline-flex; align-items: center;" title="Kopiuj do schowka">
          <span class="material-symbols-rounded" style="font-size: 13px;">content_copy</span>
          <span>Kopiuj</span>
        </button>
      </div>
    </div>
    <details class="m3-ai-thought-accordion" id="thought-${msgId}" style="display: none; background: var(--md-sys-color-surface-container-highest); border: 1px solid transparent; border-radius: var(--md-corner-s); padding: 4px 8px; font-size: 0.72rem; color: var(--md-sys-color-on-surface-variant);">
      <summary style="cursor: pointer; font-weight: 700; color: var(--md-sys-color-primary); display: flex; align-items: center; gap: 6px; user-select: none;">
        <span class="material-symbols-rounded" style="font-size: 15px;">psychology</span>
        <span>Tok myślenia (<span id="count-${msgId}">0 słów</span>)</span>
      </summary>
      <div id="text-${msgId}" style="margin-top: 4px; padding-top: 4px; border-top: 1px solid transparent; line-height: 1.4; font-style: italic; white-space: pre-wrap; max-height: 100px; overflow-y: auto;"></div>
    </details>
    <div id="content-${msgId}" style="line-height: 1.55; max-height: 90px; overflow-y: auto; position: relative; mask-image: linear-gradient(to bottom, black 50%, transparent 100%); -webkit-mask-image: linear-gradient(to bottom, black 50%, transparent 100%); transition: max-height 0.25s ease;">
      <div style="display: flex; align-items: center; gap: 6px; color: var(--md-sys-color-primary);">
        <span class="material-symbols-rounded" style="animation: spin 1s linear infinite; font-size: 16px;">auto_awesome</span>
        <span style="font-weight: 600;">Asystent analizuje fabułę bez spoilerów...</span>
      </div>
    </div>
  `;

  outputEl.appendChild(assistantBubble);
  outputEl.scrollTop = outputEl.scrollHeight;

  return {
    contentEl: document.getElementById(`content-${msgId}`),
    thoughtBox: document.getElementById(`thought-${msgId}`),
    thoughtTextEl: document.getElementById(`text-${msgId}`),
    thoughtCountEl: document.getElementById(`count-${msgId}`),
    copyBtn: document.getElementById(`copy-${msgId}`),
    collapseBtn: document.getElementById(`collapse-${msgId}`),
    collapseIcon: document.getElementById(`collapse-icon-${msgId}`),
    collapseText: document.getElementById(`collapse-text-${msgId}`)
  };
}

function setSeriesBubbleCollapsed(els, isCollapsed) {
  const { contentEl, collapseIcon, collapseText } = els;
  if (isCollapsed) {
    contentEl.style.maxHeight = "90px";
    contentEl.style.overflowY = "auto";
    contentEl.style.position = "relative";
    contentEl.style.maskImage = "linear-gradient(to bottom, black 50%, transparent 100%)";
    contentEl.style.webkitMaskImage = "linear-gradient(to bottom, black 50%, transparent 100%)";
    if (collapseIcon) collapseIcon.innerText = "unfold_more";
    if (collapseText) collapseText.innerText = "Rozwiń";
  } else {
    contentEl.style.maxHeight = "none";
    contentEl.style.overflowY = "visible";
    contentEl.style.maskImage = "none";
    contentEl.style.webkitMaskImage = "none";
    if (collapseIcon) collapseIcon.innerText = "unfold_less";
    if (collapseText) collapseText.innerText = "Zwiń";
  }
}

function bindSeriesBubbleControls(els, bubbleState) {
  if (els.collapseBtn && els.contentEl) {
    els.collapseBtn.onclick = () => {
      bubbleState.isCollapsed = !bubbleState.isCollapsed;
      setSeriesBubbleCollapsed(els, bubbleState.isCollapsed);
    };
  }

  if (els.copyBtn) {
    els.copyBtn.onclick = () => {
      if (!bubbleState.fullText) return;
      navigator.clipboard.writeText(bubbleState.fullText).then(() => {
        showToastNotification("Skopiowano odpowiedź do schowka!", "success");
      }).catch(() => {
        showToastNotification("Nie udało się skopiować do schowka.", "error");
      });
    };
  }
}

function createSeriesStreamHandlers(els, outputEl, bubbleState) {
  return {
    onToken: (delta, fullText) => {
      bubbleState.fullText = fullText;
      if (els.contentEl) {
        els.contentEl.innerHTML = formatAiMarkdown(fullText);
        if (bubbleState.isCollapsed) {
          els.contentEl.scrollTop = els.contentEl.scrollHeight;
        }
        outputEl.scrollTop = outputEl.scrollHeight;
      }
    },
    onThought: (deltaThought, fullThoughtText) => {
      if (els.thoughtBox && els.thoughtTextEl) {
        els.thoughtBox.style.display = "block";
        els.thoughtTextEl.innerText = fullThoughtText;
        if (els.thoughtCountEl) {
          const words = fullThoughtText.trim().split(/\s+/).length;
          els.thoughtCountEl.innerText = `${words} słów`;
        }
      }
    }
  };
}

function openSeriesAiModal(show) {
  if (!isAiConfigured()) {
    showToastNotification("Aby korzystać z Asystenta AI, najpierw skonfiguruj swój klucz API.", "info");
    openCloudSyncModal("ai");
    return;
  }

  const sheet = document.getElementById("m3-sheet-ai-series");
  const titleEl = document.getElementById("m3-ai-series-title");
  const progressEl = document.getElementById("m3-ai-series-progress");
  const outputEl = document.getElementById("m3-ai-series-output");
  const inputEl = document.getElementById("m3-ai-series-input");
  const closeBtn = document.getElementById("m3-ai-series-close");
  const resetBtn = document.getElementById("m3-ai-btn-reset-series");
  const sendBtn = document.getElementById("m3-ai-series-send-btn");

  if (!seriesConversations[show.uuid]) {
    seriesConversations[show.uuid] = [];
  }

  if (titleEl) titleEl.innerText = `Asystent: ${show.title}`;
  if (progressEl) progressEl.innerText = `Postęp: ${show.latest_progress || 'Początek serialu'} • 🛡️ 100% Bez spoilerów`;
  if (inputEl) inputEl.value = "";

  const resetThread = () => {
    seriesConversations[show.uuid] = [];
    if (outputEl) {
      outputEl.innerHTML = `<span style="color: var(--md-sys-color-on-surface-variant); font-style: italic;">Kliknij jedno z szybkich zapytań lub zadaj pytanie. Możesz swobodnie kontynuować rozmowę i dopytywać o wątki!</span>`;
    }
  };

  if (resetBtn) {
    resetBtn.onclick = resetThread;
  }

  if (closeBtn && sheet) {
    closeBtn.onclick = () => sheet.classList.remove("active");
  }

  const sendSeriesMessage = async (queryText) => {
    if (!queryText || !queryText.trim()) return;

    inputEl.value = "";

    // If initial empty state, clear it
    if (outputEl && seriesConversations[show.uuid].length === 0) {
      outputEl.innerHTML = "";
    }

    // 1. User Bubble
    appendSeriesUserBubble(outputEl, queryText);

    // 2. Assistant Bubble
    const els = buildSeriesAssistantBubble(outputEl);
    const bubbleState = { fullText: "", isCollapsed: true };
    bindSeriesBubbleControls(els, bubbleState);
    const handlers = createSeriesStreamHandlers(els, outputEl, bubbleState);

    // Prepare multi-turn messages
    if (seriesConversations[show.uuid].length === 0) {
      seriesConversations[show.uuid].push({
        role: "system",
        content: buildSeriesSystemPrompt(show.title, show.latest_progress)
      });
    }
    seriesConversations[show.uuid].push({ role: "user", content: queryText });

    try {
      const answer = await streamAiChat({
        messages: seriesConversations[show.uuid],
        temperature: 0.5,
        max_tokens: 1600,
        ...handlers
      });
      seriesConversations[show.uuid].push({ role: "assistant", content: answer });
    } catch (err) {
      if (els.contentEl) {
        els.contentEl.innerHTML = `<span style="color: var(--md-sys-color-error); font-weight: 600;">🔴 Błąd: ${escapeHtml(err.message)}</span>`;
      }
    }
  };

  bindSeriesQuickPrompts(show, sendSeriesMessage);

  if (sendBtn && inputEl) {
    sendBtn.onclick = () => {
      sendSeriesMessage(inputEl.value.trim());
    };
    inputEl.onkeydown = (e) => {
      if (e.key === "Enter") {
        sendSeriesMessage(inputEl.value.trim());
      }
    };
  }

  if (sheet) sheet.classList.add("active");
}

function bindSeriesQuickPrompts(show, sendSeriesMessage) {
  const btnRecap = document.getElementById("m3-ai-btn-recap-previous");
  const btnWhoIsWho = document.getElementById("m3-ai-btn-who-is-who");
  const btnLastEvents = document.getElementById("m3-ai-btn-last-events");

  if (btnRecap) {
    btnRecap.onclick = () => sendSeriesMessage(`Podsumuj najważniejsze wydarzenia z poprzednich sezonów, które doprowadziły do stanu na odcinku ${show.latest_progress || 'początek serialu'}, bez żadnych spoilerów do przodu.`);
  }
  if (btnWhoIsWho) {
    btnWhoIsWho.onclick = () => sendSeriesMessage(`Kto jest kim w serialu na etapie odcinka ${show.latest_progress || 'początek serialu'}? Wyjaśnij krótko relacje głównych bohaterów.`);
  }
  if (btnLastEvents) {
    btnLastEvents.onclick = () => sendSeriesMessage(`Co wydarzyło się w ostatnich odcinkach przed obecnym stanem (${show.latest_progress || 'początek serialu'})? Przypomnij kluczowe wątki.`);
  }
}

window.openEpisodeTracker = openEpisodeTracker;
window.renderShows = renderShows;
