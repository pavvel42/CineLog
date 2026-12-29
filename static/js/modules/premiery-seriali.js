// ==========================================================================
// CineLog - premiery seriali spoza listy oglądanych: debiuty, nowości i powroty obejrzanych
// Każda funkcja zwraca { pelna, pozycje }; zapamiętuje je premiery-vod.js.
// ==========================================================================

import { state, poKilkaNaraz, tmdbIdOf } from './state.js';
import { SWIATOWE, ZAPYTAN_NARAZ, dataZa, zTmdb, zeSzczegolami, skrot, platformy, idMoichPlatform, mojaPlatforma } from './terminy-tmdb.js';

const DNI_NAPRZOD = 60;
const DNI_NOWOSCI = 45;
// Gatunki TMDb: wiadomości, reality, telenowela, talk-show. Wychodzą stale i zasłaniałyby seriale.
const POMIJANE_GATUNKI = [10763, 10764, 10766, 10767];

/** Platforma z ustawień VOD → identyfikatory jej stacji (`networks`) w TMDb. */
const STACJE = {
  "Netflix": [213],
  "HBO Max": [49, 3186],
  "Disney Plus": [2739],
  "Amazon Prime Video": [1024],
  "Apple TV": [2552],
  "CANAL+": [9779]
};

const PUSTY_WYNIK = { pelna: true, pozycje: [] };

const bezPomijanych = (lista) => lista && {
  ...lista,
  results: (lista.results || []).filter(s => !(s.genre_ids || []).some(g => POMIJANE_GATUNKI.includes(g)))
};

/**
 * Platforma, na której serial zadebiutuje. Gdy nadaje go też zwykła telewizja, data z TMDb jest datą telewizyjną,
 * więc takiego serialu nie zapowiadamy.
 */
function platformaDebiutu(serial, krajowy) {
  const serwisy = serial.networks.map(n => Object.keys(STACJE).find(p => STACJE[p].includes(n.id)));
  if (!serwisy.every(Boolean)) return "";
  return serwisy.find(p => platformy().includes(p) && (krajowy || SWIATOWE.includes(p))) || "";
}

/** Seriale, które dopiero zadebiutują na platformach użytkownika. */
export async function pobierzDebiuty(klucz) {
  const stacje = platformy().flatMap(p => STACJE[p] || []);
  if (!stacje.length) return PUSTY_WYNIK;
  const zakres = {
    with_networks: stacje.join("|"),
    "first_air_date.gte": dataZa(0),
    "first_air_date.lte": dataZa(DNI_NAPRZOD),
    sort_by: "popularity.desc",
    include_adult: "false"
  };
  // Krajowe produkcje mają w TMDb małą popularność: osobne pytanie i pierwsze miejsce chronią je przed limitem sekcji.
  const listy = await Promise.all([
    zTmdb("discover/tv", klucz, { ...zakres, with_origin_country: state.userVodCountry }),
    zTmdb("discover/tv", klucz, zakres)
  ]);
  const { pelna, pozycje } = await zeSzczegolami(listy.map(bezPomijanych), klucz, "tv");
  return {
    pelna,
    pozycje: pozycje.flatMap(s => {
      const krajowy = (s.origin_country || []).includes(state.userVodCountry);
      const serwis = platformaDebiutu(s, krajowy);
      return serwis ? [{ ...skrot(s), serwis, swiatowa: !krajowy }] : [];
    })
  };
}

/** Seriale, które niedawno zadebiutowały i są w abonamentach użytkownika. */
export async function pobierzNoweSeriale(klucz) {
  const id = idMoichPlatform();
  if (!id.length) return PUSTY_WYNIK;
  const lista = await zTmdb("discover/tv", klucz, {
    watch_region: state.userVodCountry,
    with_watch_monetization_types: "flatrate",
    with_watch_providers: id.join("|"),
    "first_air_date.gte": dataZa(-DNI_NOWOSCI),
    "first_air_date.lte": dataZa(0),
    sort_by: "popularity.desc",
    include_adult: "false"
  });
  const { pelna, pozycje } = await zeSzczegolami([bezPomijanych(lista)], klucz, "tv");
  return {
    pelna,
    pozycje: pozycje.flatMap(s => {
      const serwis = mojaPlatforma(s.dostawcy);
      return serwis ? [{ ...skrot(s), serwis, swiatowa: false }] : [];
    })
  };
}

/** Kod odcinka, np. S03E01. */
export const kodOdcinka = (o) => `S${String(o.season_number).padStart(2, "0")}E${String(o.episode_number).padStart(2, "0")}`;

/**
 * Obejrzane seriale z ogłoszoną datą nowego odcinka. Pytamy o wszystkie, bo status „Ended” zapisany
 * w bibliotece pochodzi sprzed ogłoszenia kontynuacji.
 */
export async function pobierzPowroty(klucz) {
  const id = [...new Set(state.shows.filter(s => s && s.status === "watched").map(s => tmdbIdOf(s.tmdb_id)).filter(Boolean))];
  const seriale = await poKilkaNaraz(id, ZAPYTAN_NARAZ, nr => zTmdb(`tv/${nr}`, klucz));
  return {
    pelna: seriale.every(Boolean),
    pozycje: seriale.flatMap(s => {
      const odcinek = s?.next_episode_to_air;
      if (!odcinek?.air_date) return [];
      const kod = kodOdcinka(odcinek);
      return [{ tmdb_id: s.id, release_date: odcinek.air_date, opis: odcinek.name ? `${kod} • ${odcinek.name}` : kod }];
    })
  };
}
