// ==========================================================================
// CineLog - premiery z TMDb: zapytania, platformy użytkownika i wybór daty dla jego kraju
// ==========================================================================

import { state, fetchWithTimeout, poKilkaNaraz } from './state.js';
import { getUserLanguage, TMDB_GLOBAL_VOD_MAP } from './vod.js';

export const KINOWE = [2, 3]; // typy premier TMDb: ograniczona i szeroka dystrybucja kinowa
export const CYFROWA = 4;
const KRAJOW_DLA_DATY_SWIATOWEJ = 3;
export const ZAPYTAN_NARAZ = 6;

/** Nazwa platformy z ustawień VOD → jak TMDb zapisuje ją w uwadze do daty i jak ją pokazujemy. */
const SERWISY = {
  "Netflix": { wzor: /netflix/i, nazwa: "Netflix" },
  "HBO Max": { wzor: /\bhbo\b|^max$/i, nazwa: "HBO Max" },
  "Disney Plus": { wzor: /disney/i, nazwa: "Disney+" },
  "Amazon Prime Video": { wzor: /prime video|amazon prime/i, nazwa: "Prime Video" },
  "SkyShowtime": { wzor: /skyshowtime/i, nazwa: "SkyShowtime" },
  "Apple TV": { wzor: /apple tv/i, nazwa: "Apple TV+" },
  "CANAL+": { wzor: /canal ?\+/i, nazwa: "CANAL+" },
  "Player": { wzor: /^player/i, nazwa: "Player" },
  "Polsat Box Go": { wzor: /polsat/i, nazwa: "Polsat Box Go" },
  "TVP VOD": { wzor: /\btvp\b/i, nazwa: "TVP VOD" },
  "CDA Premium": { wzor: /\bcda\b/i, nazwa: "CDA Premium" },
  "MUBI": { wzor: /\bmubi\b/i, nazwa: "MUBI" }
};
// Te serwisy wypuszczają własne filmy tego samego dnia na całym świecie.
export const SWIATOWE = ["Netflix", "HBO Max", "Disney Plus", "Amazon Prime Video", "Apple TV"];

/** Platformy zaznaczone w ustawieniach VOD i ich identyfikatory dostawców w TMDb. */
export const platformy = () => state.userVodSubscriptions || [];
const idPlatformy = (serwis) => (TMDB_GLOBAL_VOD_MAP[serwis] || "").split("|").filter(Boolean);
export const idMoichPlatform = () => platformy().flatMap(idPlatformy);
/** Pierwsza platforma użytkownika, która ma tytuł w abonamencie. */
export const mojaPlatforma = (dostawcy) => platformy().find(p => dostawcy.some(d => idPlatformy(p).includes(String(d.provider_id)))) || "";

export const nazwaSerwisu = (serwis) => SERWISY[serwis]?.nazwa || serwis;
const serwisZUwagi = (uwaga) => Object.keys(SERWISY).find(s => SERWISY[s].wzor.test(String(uwaga || "").trim())) || "";

/** Data RRRR-MM-DD w strefie użytkownika, przesunięta o `dni` od dziś. */
export function dataZa(dni) {
  const d = new Date();
  d.setDate(d.getDate() + dni);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Odpowiedź TMDb albo `null`, gdy zapytanie się nie powiodło. */
export async function zTmdb(sciezka, klucz, parametry = {}) {
  try {
    const q = new URLSearchParams({ api_key: klucz, language: getUserLanguage(), ...parametry });
    const res = await fetchWithTimeout(`https://api.themoviedb.org/3/${sciezka}?${q}`);
    return res.ok ? await res.json() : null;
  } catch (e) {
    console.debug("CineLog: TMDb nie odpowiedział (premiery filmowe)", e);
    return null;
  }
}

/** Tytuł nieprzetłumaczony, z literami spoza alfabetu łacińskiego (np. telugu w Polsce). */
const nieczytelnyTytul = (f) => f.title === f.original_title && /(?!\p{Script=Latin})\p{L}/u.test(f.title)
  && !getUserLanguage().startsWith(f.original_language);

/** Pozycja z `discover`: serial dostaje te same nazwy pól co film. */
const jakFilm = (f) => (f.name ? { ...f, title: f.name, original_title: f.original_name, release_date: f.first_air_date } : f);

/**
 * Pozycje z list `discover` ze szczegółami; `pelna` mówi, czy żadne zapytanie nie zawiodło.
 * @param {(object|null)[]} listy odpowiedzi `discover`
 * @param {string} klucz klucz TMDb
 * @param {"movie"|"tv"} rodzaj
 */
export async function zeSzczegolami(listy, klucz, rodzaj) {
  const pozycje = new Map(listy.flatMap(l => l?.results || []).map(jakFilm)
    .filter(f => f.id && f.title && !nieczytelnyTytul(f)).map(f => [f.id, f]));
  const dodatki = rodzaj === "movie" ? "release_dates,watch/providers" : "watch/providers";
  const szczegoly = await poKilkaNaraz([...pozycje.values()], ZAPYTAN_NARAZ, async f => {
    const s = await zTmdb(`${rodzaj}/${f.id}`, klucz, { append_to_response: dodatki });
    return s && { ...f, release_dates: s.release_dates, networks: s.networks || [], dostawcy: s["watch/providers"]?.results?.[state.userVodCountry]?.flatrate || [] };
  });
  return { pelna: listy.every(Boolean) && szczegoly.every(Boolean), pozycje: szczegoly.filter(Boolean) };
}

export const skrot = (f) => ({ tmdb_id: f.id, title: f.title, release_date: f.release_date, poster_path: f.poster_path || "" });

/** Daty premier z odpowiedzi `release_dates`: [{ kraj, typ, data, serwis }]. */
const wydania = (film) => (film.release_dates?.results || []).flatMap(k => (k.release_dates || []).map(p => (
  { kraj: k.iso_3166_1, typ: p.type, data: String(p.release_date).slice(0, 10), serwis: serwisZUwagi(p.note) }
)));
const wgDaty = (a, b) => a.data.localeCompare(b.data);

/** Najwcześniejsza premiera kinowa w kraju użytkownika. */
const dataKinowa = (film) => wydania(film).filter(w => w.kraj === state.userVodCountry && KINOWE.includes(w.typ)).sort(wgDaty)[0]?.data || "";

/** Ostatnia cyfrowa premiera w kraju użytkownika, która już była. */
export const minionaDataVod = (film) => wydania(film)
  .filter(w => w.kraj === state.userVodCountry && w.typ === CYFROWA && w.data <= dataZa(0)).sort(wgDaty).pop()?.data || "";

/**
 * Nadchodząca premiera cyfrowa dla użytkownika. Dat dla Polski jest w TMDb mało, więc zastępuje je data,
 * którą ten sam serwis podał w kilku krajach. Nie dotyczy to filmów z premierą kinową w kraju użytkownika:
 * tam prawa ma dystrybutor, a nie serwis, który pokazuje film za granicą.
 * @returns {{data: string, serwis: string, swiatowa: boolean} | null}
 */
export function terminVod(film) {
  const przyszle = wydania(film).filter(w => w.typ === CYFROWA && w.data >= dataZa(0)).sort(wgDaty);
  const lokalna = przyszle.find(w => w.kraj === state.userVodCountry);
  if (lokalna) return { data: lokalna.data, serwis: lokalna.serwis, swiatowa: false };
  if (dataKinowa(film)) return null;

  const kraje = new Map();
  przyszle.filter(w => SWIATOWE.includes(w.serwis)).forEach(w => {
    const klucz = `${w.data}|${w.serwis}`;
    kraje.set(klucz, (kraje.get(klucz) || new Set()).add(w.kraj));
  });
  const [klucz, zbior] = [...kraje].sort((a, b) => b[1].size - a[1].size)[0] || [];
  if (!klucz || zbior.size < KRAJOW_DLA_DATY_SWIATOWEJ) return null;
  const [data, serwis] = klucz.split("|");
  return { data, serwis, swiatowa: true };
}

export function opisVod({ serwis, swiatowa }) {
  if (!serwis) return "Premiera VOD";
  return swiatowa ? `${nazwaSerwisu(serwis)} • data światowa` : nazwaSerwisu(serwis);
}

/**
 * Najbliższa premiera filmu dla użytkownika: kino, potem VOD, a bez nich data ogólna.
 * @returns {{data: string, opis: string}}
 */
export function najblizszyTermin(film) {
  const kino = dataKinowa(film);
  if (kino >= dataZa(0)) return { data: kino, opis: "Premiera kinowa" };
  const vod = terminVod(film);
  if (vod) return { data: vod.data, opis: opisVod(vod) };
  return { data: kino || film.release_date || "", opis: "Premiera kinowa / VOD" };
}
