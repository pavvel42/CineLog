// ==========================================================================
// CineLog - „Oglądaj dalej”: następny wyemitowany odcinek seriali w trakcie
// ==========================================================================

import { state, tmdbIdOf, clientTmdbKey, fetchWithTimeout, apiFetch, isRealDetail, escapeHtml, safeUrl, getGradientForTitle } from './state.js';
import { showToastNotification, falistyPostep, dodajStrzalkiKaruzeli } from './ui.js';
import { openEpisodeTracker, ustawObejrzenieOdcinka } from './shows.js';

// Dane o emisji leżą poza biblioteką: samo wejście w „Seriale” nie może jej zmieniać ani wysyłać na Dysk.
const KLUCZ_PAMIECI = "cinelog_continue_cache";
const WAZNOSC_MS = 24 * 60 * 60 * 1000;
const PONOWIENIE_PO_BLEDZIE_MS = 5 * 60 * 1000;
const LIMIT_KART = 12;
const ROZMIAR_PORCJI = 6;

const wTrakciePobierania = new Map();
const bledy = new Map();
let generacja = 0;

function wczytajPamiec() {
  try {
    return JSON.parse(localStorage.getItem(KLUCZ_PAMIECI)) || {};
  } catch (e) {
    return {};
  }
}

function zapiszWPamieci(id, emisja) {
  const teraz = Date.now();
  const aktualne = Object.entries(wczytajPamiec()).filter(([, wpis]) => teraz - wpis.czas < WAZNOSC_MS);
  try {
    localStorage.setItem(KLUCZ_PAMIECI, JSON.stringify({ ...Object.fromEntries(aktualne), [id]: { ...emisja, czas: teraz } }));
  } catch (e) {
    console.debug("CineLog: oglądaj dalej: brak miejsca na pamięć podręczną", e);
  }
}

/** Liczba odcinków w sezonach, ostatni wyemitowany odcinek i kadr — z TMDb albo przez własny serwer. */
async function pobierzZeZrodla(id) {
  const klucz = clientTmdbKey();
  if (klucz) {
    const res = await fetchWithTimeout(`https://api.themoviedb.org/3/tv/${id}?api_key=${encodeURIComponent(klucz)}&language=pl-PL`);
    if (!res.ok) throw new Error(`TMDb: HTTP ${res.status}`);
    const dane = await res.json();
    const ostatni = dane.last_episode_to_air;
    return {
      sezony: Object.fromEntries((dane.seasons || []).filter(s => s.season_number > 0).map(s => [s.season_number, s.episode_count || 0])),
      ostatni: ostatni ? [ostatni.season_number, ostatni.episode_number] : null,
      kadr: dane.backdrop_path ? `https://image.tmdb.org/t/p/w780${dane.backdrop_path}` : "",
    };
  }
  if (!state.backendAvailable) return null;
  const dane = await (await apiFetch(`/api/search_detail?type=series&tmdb_id=${id}`)).json();
  if (!isRealDetail(dane)) return null;
  return {
    sezony: dane.season_ep_counts || {},
    ostatni: dane.last_aired ? [dane.last_aired.season, dane.last_aired.episode] : null,
    kadr: dane.backdrop_url || "",
  };
}

function pobierzEmisje(show) {
  const id = tmdbIdOf(show.tmdb_id);
  const zapamietane = wczytajPamiec()[id];
  if (zapamietane && Date.now() - zapamietane.czas < WAZNOSC_MS) return Promise.resolve(zapamietane);
  if (Date.now() - (bledy.get(id) || 0) < PONOWIENIE_PO_BLEDZIE_MS) return Promise.resolve(null);

  if (!wTrakciePobierania.has(id)) {
    wTrakciePobierania.set(id, pobierzZeZrodla(id)
      .then(emisja => {
        if (emisja) zapiszWPamieci(id, emisja);
        return emisja;
      })
      .catch(e => {
        bledy.set(id, Date.now());
        console.debug("CineLog: oglądaj dalej: brak danych o emisji", e);
        return null;
      })
      .finally(() => wTrakciePobierania.delete(id)));
  }
  return wTrakciePobierania.get(id);
}

/**
 * Pierwszy odcinek po najdalszym obejrzanym, o ile został już wyemitowany.
 * Gdy biblioteka ma w sezonie wyższy numer niż TMDb (odcinki podwójne liczone jako dwa),
 * numeracje się rozjeżdżają i zamiast zgadywać nie proponujemy nic.
 * @returns {{sezon: number, odcinek: number, wSezonie: number, obejrzane: number}|null}
 */
export function nastepnyOdcinek(show, emisja) {
  const obejrzane = (show.episodes_watched || []).filter(e => e.season > 0);
  if (!emisja || !emisja.ostatni || !obejrzane.length) return null;

  const ostatniSezon = Math.max(...obejrzane.map(e => e.season));
  const ostatniOdcinek = Math.max(...obejrzane.filter(e => e.season === ostatniSezon).map(e => e.episode));
  const dlugosc = (nr) => Number(emisja.sezony[nr]) || 0;
  if (ostatniOdcinek > dlugosc(ostatniSezon)) return null;

  const [sezon, odcinek] = ostatniOdcinek < dlugosc(ostatniSezon) ? [ostatniSezon, ostatniOdcinek + 1] : [ostatniSezon + 1, 1];
  const [sezonEmisji, odcinekEmisji] = emisja.ostatni;
  const wyemitowany = sezon < sezonEmisji || (sezon === sezonEmisji && odcinek <= odcinekEmisji);
  if (odcinek > dlugosc(sezon) || !wyemitowany) return null;

  const numery = new Set(obejrzane.filter(e => e.season === sezon && e.episode > 0).map(e => e.episode));
  return { sezon, odcinek, wSezonie: dlugosc(sezon), obejrzane: numery.size };
}

function ostatniaAktywnosc(show) {
  return (show.episodes_watched || []).reduce((max, e) => {
    const data = String(e.created_at || "").replace("T", " ");
    return data > max ? data : max;
  }, "");
}

function sekcjaMaSens() {
  const zakladka = String(state.activeShowTab || "all").replace(/_shows$/, "");
  return state.mode === "shows"
    && ["all", "watching"].includes(zakladka)
    && state.activeVodFilter === "all"
    && !document.getElementById("m3-search-input")?.value.trim();
}

async function odhacz(show, { sezon, odcinek }) {
  if (!await ustawObejrzenieOdcinka(show.uuid, sezon, odcinek, true)) {
    showToastNotification("Nie udało się zapisać odcinka.", "error");
    renderOgladajDalej();
    return;
  }
  showToastNotification(`${show.title}: sezon ${sezon}, odcinek ${odcinek} obejrzany`, "success", {
    etykieta: "Cofnij",
    wykonaj: async () => {
      if (!await ustawObejrzenieOdcinka(show.uuid, sezon, odcinek, false)) showToastNotification("Nie udało się cofnąć zmiany.", "error");
    },
  });
}

function zbudujKarte({ show, emisja, nastepny }) {
  const { sezon, odcinek, wSezonie, obejrzane } = nastepny;
  const obraz = safeUrl(emisja.kadr || show.poster_url);
  const opisPrzycisku = `${show.title}: oznacz sezon ${sezon}, odcinek ${odcinek} jako obejrzany`;
  const karta = document.createElement("article");
  karta.className = "m3-continue-card";
  karta.innerHTML = `
    <div class="m3-continue-image" style="background: ${getGradientForTitle(show.title)};">
      ${obraz ? `<img src="${escapeHtml(obraz)}" alt="" loading="lazy">` : ""}
    </div>
    <div class="m3-continue-body">
      <div class="m3-continue-text">
        <button type="button" class="m3-continue-open">${escapeHtml(show.title)}</button>
        <div class="m3-continue-episode">Sezon ${Number(sezon)}, odcinek ${Number(odcinek)}</div>
      </div>
      <button type="button" class="m3-continue-check" aria-label="${escapeHtml(opisPrzycisku)}">
        <span class="material-symbols-rounded" aria-hidden="true">check</span>
      </button>
    </div>
    ${falistyPostep((obejrzane / wSezonie) * 100, `Sezon ${sezon}: obejrzane ${obejrzane} z ${wSezonie}`)}
  `;
  karta.querySelector("img")?.addEventListener("error", (e) => e.target.remove());
  karta.addEventListener("click", () => openEpisodeTracker(show));
  karta.querySelector(".m3-continue-check").addEventListener("click", (e) => {
    e.stopPropagation();
    e.currentTarget.disabled = true;
    odhacz(show, nastepny);
  });
  return karta;
}

/** Rysuje sekcję nad listą seriali albo ją chowa, gdy nie pasuje do widoku lub nie ma czego pokazać. */
export async function renderOgladajDalej() {
  const sekcja = document.getElementById("m3-continue-section");
  if (!sekcja) return;
  const moja = ++generacja;
  if (!sekcjaMaSens()) {
    sekcja.hidden = true;
    return;
  }

  const kandydaci = (state.shows || [])
    .filter(s => s && s.status === "watching" && tmdbIdOf(s.tmdb_id) && (s.episodes_watched || []).length)
    .sort((a, b) => ostatniaAktywnosc(b).localeCompare(ostatniaAktywnosc(a)));

  const pozycje = [];
  for (let i = 0; i < kandydaci.length && pozycje.length < LIMIT_KART; i += ROZMIAR_PORCJI) {
    const porcja = kandydaci.slice(i, i + ROZMIAR_PORCJI);
    const emisje = await Promise.all(porcja.map(pobierzEmisje));
    if (moja !== generacja) return;
    porcja.forEach((show, nr) => {
      const nastepny = nastepnyOdcinek(show, emisje[nr]);
      if (nastepny) pozycje.push({ show, emisja: emisje[nr], nastepny });
    });
  }

  const tor = document.getElementById("m3-continue-track");
  if (!sekcja.querySelector(".m3-carousel-arrows")) dodajStrzalkiKaruzeli(tor, sekcja.querySelector(".m3-carousel-header"));
  tor.replaceChildren(...pozycje.slice(0, LIMIT_KART).map(zbudujKarte));
  sekcja.hidden = pozycje.length === 0;
}
