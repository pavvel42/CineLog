// ==========================================================================
// CineLog - filmy przed premierą: spoza biblioteki (kina, kontynuacje) i aktualne daty z listy
// Biblioteka prawie nie zawiera filmów przed premierą, więc zakładka „Premiery” składała się z seriali.
// Moduł tylko czyta bibliotekę; wyniki trzyma w osobnym kluczu localStorage, poza kopią na Dysku.
// ==========================================================================

import { state, fetchWithTimeout, poKilkaNaraz, taSamaPozycja, tmdbIdOf } from './state.js';
import { getUserLanguage } from './vod.js';

const KLUCZ_PAMIECI = "cinelog_premiery_filmowe";
const GODZINA = 3_600_000;
const DOBA = 24 * GODZINA;
const ZAPYTAN_NARAZ = 6;
const DNI_KIN = 60;
const LIMIT_KIN = 12;
const NAJSLABSZA_LUBIANA = 3; // seria oceniona średnio niżej (w skali 1–5) nie jest polecana
const PRZERWA_PO_BLEDZIE = 60_000;
const KINOWE = [2, 3]; // typy premier TMDb: ograniczona i szeroka dystrybucja kinowa

let ostatniBlad = { klucz: "", czas: 0 };

/** Data RRRR-MM-DD w strefie użytkownika, przesunięta o `dni` od dziś. */
function dataZa(dni) {
  const d = new Date();
  d.setDate(d.getDate() + dni);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function wczytajPamiec() {
  try {
    const p = JSON.parse(localStorage.getItem(KLUCZ_PAMIECI) || "{}");
    return { kina: p.kina || null, kolekcjaFilmu: p.kolekcjaFilmu || {}, kolekcje: p.kolekcje || {} };
  } catch (e) {
    console.debug("CineLog: nieczytelna pamięć premier filmowych", e);
    return { kina: null, kolekcjaFilmu: {}, kolekcje: {} };
  }
}

function zapiszPamiec(pamiec) {
  try {
    localStorage.setItem(KLUCZ_PAMIECI, JSON.stringify(pamiec));
  } catch (e) {
    console.debug("CineLog: brak miejsca na pamięć premier filmowych", e);
  }
}

/** Odpowiedź TMDb albo `null`, gdy zapytanie się nie powiodło. */
async function zTmdb(sciezka, klucz, parametry = {}) {
  try {
    const q = new URLSearchParams({ api_key: klucz, language: getUserLanguage(), ...parametry });
    const res = await fetchWithTimeout(`https://api.themoviedb.org/3/${sciezka}?${q}`);
    return res.ok ? await res.json() : null;
  } catch (e) {
    console.debug("CineLog: TMDb nie odpowiedział (premiery filmowe)", e);
    return null;
  }
}

const skrot = (f) => ({ tmdb_id: f.id, title: f.title, release_date: f.release_date, poster_path: f.poster_path || "" });

async function pobierzKina(pamiec, klucz, odswiez) {
  const znacznik = `${state.userVodCountry}|${getUserLanguage()}`;
  const swieze = pamiec.kina && pamiec.kina.znacznik === znacznik && Date.now() - pamiec.kina.czas < 12 * GODZINA;
  if (swieze && !odswiez) return true;
  if (!odswiez && ostatniBlad.klucz === klucz && Date.now() - ostatniBlad.czas < PRZERWA_PO_BLEDZIE) return false;
  const dane = await zTmdb("discover/movie", klucz, {
    region: state.userVodCountry,
    with_release_type: KINOWE.join("|"),
    "release_date.gte": dataZa(0),
    "release_date.lte": dataZa(DNI_KIN),
    "primary_release_date.gte": dataZa(-365), // bez wznowień starych filmów
    sort_by: "popularity.desc",
    include_adult: "false"
  });
  if (!dane) {
    ostatniBlad = { klucz, czas: Date.now() };
    return false;
  }
  pamiec.kina = { znacznik, czas: Date.now(), filmy: (dane.results || []).filter(f => f.id && f.title && f.release_date).map(skrot) };
  zapiszPamiec(pamiec);
  return true;
}

/** Ustala, do której serii (kolekcji TMDb) należą obejrzane filmy, i pobiera zapowiedzi tych serii. */
async function pobierzKolekcje(pamiec, klucz, odswiez) {
  const obejrzane = [...new Set(state.movies.filter(m => m && m.status === "watched").map(m => tmdbIdOf(m.tmdb_id)).filter(Boolean))];
  // Film bez serii może ją dostać dopiero wtedy, gdy ktoś zapowie kontynuację, więc „brak” ma termin ważności.
  const doSprawdzenia = obejrzane.filter(id => {
    const wpis = pamiec.kolekcjaFilmu[id];
    return !wpis || (!wpis[0] && Date.now() - wpis[1] > 30 * DOBA);
  });
  let sprawdzone = 0;
  await poKilkaNaraz(doSprawdzenia, ZAPYTAN_NARAZ, async id => {
    const film = await zTmdb(`movie/${id}`, klucz);
    if (!film) return;
    pamiec.kolekcjaFilmu[id] = [film.belongs_to_collection?.id || 0, Date.now()];
    if (++sprawdzone % 50 === 0) zapiszPamiec(pamiec); // przerwane sprawdzanie dużej biblioteki rusza od tego miejsca
  });

  const serie = [...new Set(obejrzane.map(id => pamiec.kolekcjaFilmu[id]?.[0]).filter(Boolean))];
  const nieaktualne = serie.filter(id => odswiez || !pamiec.kolekcje[id] || Date.now() - pamiec.kolekcje[id].czas > 7 * DOBA);
  await poKilkaNaraz(nieaktualne, ZAPYTAN_NARAZ, async id => {
    const seria = await zTmdb(`collection/${id}`, klucz);
    if (!seria) return;
    pamiec.kolekcje[id] = { czas: Date.now(), zapowiedzi: (seria.parts || []).filter(f => f.title && f.release_date >= dataZa(0)).map(skrot) };
  });
  if (doSprawdzenia.length || nieaktualne.length) zapiszPamiec(pamiec);
}

/**
 * Pobiera premiery kinowe w kraju użytkownika i zapowiedzi serii, których filmy obejrzał.
 * @param {string} klucz klucz TMDb
 * @param {boolean} odswiez pomiń pamięć podręczną
 * @param {() => Promise<void>} poKinach wołane, gdy premiery kinowe są już dostępne (serie trwają dłużej)
 */
export async function pobierzFilmySpozaBiblioteki(klucz, odswiez, poKinach) {
  const pamiec = wczytajPamiec();
  // Odrzucony klucz albo brak sieci: nie pytamy o setki filmów z biblioteki.
  if (!await pobierzKina(pamiec, klucz, odswiez)) return;
  await poKinach();
  await pobierzKolekcje(pamiec, klucz, odswiez);
}

function lubianaSeria(filmy) {
  const oceny = filmy.map(m => m.rating).filter(o => o >= 1);
  return !oceny.length || oceny.reduce((suma, o) => suma + o, 0) / oceny.length >= NAJSLABSZA_LUBIANA;
}

/**
 * Filmy przed premierą spoza biblioteki, z pamięci podręcznej (bez zapytań).
 * @returns {{kina: object[], kontynuacje: object[], datyKin: Map<number, string>}} pozycje z polami tmdb_id, title,
 *   release_date, poster_path (kontynuacje także `po`: tytuł ostatniego obejrzanego filmu serii) oraz daty premier
 *   kinowych w kraju użytkownika, także dla filmów, które są już w bibliotece
 */
export function filmySpozaBiblioteki() {
  const pamiec = wczytajPamiec();
  const nowe = (filmy) => filmy.filter(f => f.release_date >= dataZa(0) && !state.movies.some(m => taSamaPozycja(m, f)));

  const wgSerii = new Map();
  state.movies.forEach(m => {
    const seria = m && m.status === "watched" && pamiec.kolekcjaFilmu[tmdbIdOf(m.tmdb_id)]?.[0];
    if (seria) wgSerii.set(seria, [...(wgSerii.get(seria) || []), m]);
  });
  const kontynuacje = [...wgSerii].filter(([, filmy]) => lubianaSeria(filmy)).flatMap(([id, filmy]) => {
    const ostatni = filmy.reduce((a, b) => ((b.release_date || "") > (a.release_date || "") ? b : a));
    return nowe(pamiec.kolekcje[id]?.zapowiedzi || []).map(f => ({ ...f, po: ostatni.title }));
  });

  const juzSa = new Set(kontynuacje.map(f => f.tmdb_id));
  const kina = nowe(pamiec.kina?.filmy || []).filter(f => !juzSa.has(f.tmdb_id)).slice(0, LIMIT_KIN);
  return { kina, kontynuacje, datyKin: new Map((pamiec.kina?.filmy || []).map(f => [f.tmdb_id, f.release_date])) };
}

/** Najwcześniejsza premiera kinowa w kraju użytkownika, a bez niej data ogólna. */
function dataWKraju(film) {
  const kraj = (film.release_dates?.results || []).find(k => k.iso_3166_1 === state.userVodCountry);
  const daty = (kraj?.release_dates || []).filter(p => KINOWE.includes(p.type)).map(p => String(p.release_date).slice(0, 10)).sort();
  return daty[0] || film.release_date || "";
}

/**
 * Aktualne daty premier filmów z listy „Do obejrzenia”: premiery bywają przesuwane, a zapisana data
 * pochodzi z dnia dodania. Biblioteki nie zmienia.
 * @param {string} klucz klucz TMDb
 * @param {Map<string, string>} daty uuid → data RRRR-MM-DD; uzupełniane, już znanych filmów nie sprawdza
 */
export async function aktualneDatyZListy(klucz, daty) {
  const odKiedy = dataZa(-365);
  const filmy = state.movies.filter(m => m && m.status === "watchlist" && tmdbIdOf(m.tmdb_id) && !daty.has(m.uuid)
    && (!m.release_date || m.release_date.slice(0, 10) >= odKiedy));
  await poKilkaNaraz(filmy, ZAPYTAN_NARAZ, async m => {
    const film = await zTmdb(`movie/${tmdbIdOf(m.tmdb_id)}`, klucz, { append_to_response: "release_dates" });
    const data = film && dataWKraju(film);
    if (data) daty.set(m.uuid, data);
  });
}
