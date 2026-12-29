// ==========================================================================
// CineLog - premiery filmów na VOD: zapowiedzi i nowości na platformach użytkownika
// Wyniki są w osobnym kluczu localStorage, poza biblioteką i kopią na Dysku.
// ==========================================================================

import { state, poKilkaNaraz, taSamaPozycja } from './state.js';
import { getUserLanguage, TMDB_GLOBAL_VOD_MAP } from './vod.js';
import { CYFROWA, dataZa, zTmdb, skrot, terminVod, minionaDataVod } from './terminy-tmdb.js';

const KLUCZ_PAMIECI = "cinelog_premiery_vod";
const WAZNOSC = 12 * 3_600_000;
const ZAPYTAN_NARAZ = 6;
const DNI_NAPRZOD = 60;
const DNI_NOWOSCI = 45;
const LIMIT = 12;
// Kraje z najpełniejszymi datami cyfrowymi w TMDb: stąd bierzemy kandydatów, których w danych krajowych brakuje.
const KRAJE_ZRODLOWE = ["US", "GB", "DE"];

const platformy = () => state.userVodSubscriptions || [];
const idPlatformy = (serwis) => (TMDB_GLOBAL_VOD_MAP[serwis] || "").split("|").filter(Boolean);
const znacznik = () => [state.userVodCountry, getUserLanguage(), ...[...platformy()].sort()].join("|");

function wczytajPamiec() {
  try {
    const p = JSON.parse(localStorage.getItem(KLUCZ_PAMIECI) || "{}");
    return { znacznik: p.znacznik || "", czas: p.czas || 0, wkrotce: p.wkrotce || [], nowosci: p.nowosci || [] };
  } catch (e) {
    console.debug("CineLog: nieczytelna pamięć premier VOD", e);
    return { znacznik: "", czas: 0, wkrotce: [], nowosci: [] };
  }
}

/** Film bez tytułu w języku użytkownika, zapisany pismem, którego ten język nie używa (np. telugu w Polsce). */
const nieczytelnyTytul = (f) => f.title === f.original_title && !/\p{Script=Latin}|\d/u.test(f.title)
  && !getUserLanguage().startsWith(f.original_language);

/** Lista filmów ze szczegółami; `pelna` mówi, czy żadne zapytanie nie zawiodło. */
async function zeSzczegolami(listy, klucz) {
  const filmy = new Map(listy.flatMap(l => l?.results || []).filter(f => f.id && f.title && !nieczytelnyTytul(f)).map(f => [f.id, f]));
  const szczegoly = await poKilkaNaraz([...filmy.values()], ZAPYTAN_NARAZ, async f => {
    const s = await zTmdb(`movie/${f.id}`, klucz, { append_to_response: "release_dates,watch/providers" });
    return s && { ...f, release_dates: s.release_dates, dostawcy: s["watch/providers"]?.results?.[state.userVodCountry]?.flatrate || [] };
  });
  return { pelna: listy.every(Boolean) && szczegoly.every(Boolean), filmy: szczegoly.filter(Boolean) };
}

async function pobierzWkrotce(klucz) {
  const kraje = [...new Set([state.userVodCountry, ...KRAJE_ZRODLOWE])];
  const listy = await poKilkaNaraz(kraje, ZAPYTAN_NARAZ, region => zTmdb("discover/movie", klucz, {
    region,
    with_release_type: String(CYFROWA),
    "release_date.gte": dataZa(0),
    "release_date.lte": dataZa(DNI_NAPRZOD),
    "primary_release_date.gte": dataZa(-365), // bez starych filmów, które tylko zmieniają platformę
    sort_by: "popularity.desc",
    include_adult: "false"
  }));
  const { pelna, filmy } = await zeSzczegolami(listy, klucz);
  return {
    pelna,
    filmy: filmy.flatMap(f => {
      const t = terminVod(f);
      return t && t.data <= dataZa(DNI_NAPRZOD) ? [{ ...skrot(f), release_date: t.data, serwis: t.serwis, swiatowa: t.swiatowa }] : [];
    })
  };
}

async function pobierzNowosci(klucz) {
  const id = platformy().flatMap(idPlatformy);
  if (!id.length) return { pelna: true, filmy: [] };
  const lista = await zTmdb("discover/movie", klucz, {
    watch_region: state.userVodCountry,
    with_watch_monetization_types: "flatrate",
    with_watch_providers: id.join("|"),
    "primary_release_date.gte": dataZa(-DNI_NOWOSCI),
    "primary_release_date.lte": dataZa(0),
    sort_by: "popularity.desc",
    include_adult: "false"
  });
  const { pelna, filmy } = await zeSzczegolami([lista], klucz);
  return {
    pelna,
    filmy: filmy.flatMap(f => {
      const serwis = platformy().find(p => f.dostawcy.some(d => idPlatformy(p).includes(String(d.provider_id))));
      return serwis ? [{ ...skrot(f), release_date: minionaDataVod(f) || f.release_date, serwis, swiatowa: false }] : [];
    })
  };
}

/**
 * Pobiera zapowiedzi i nowości VOD dla kraju i platform użytkownika.
 * @param {string} klucz klucz TMDb
 * @param {boolean} odswiez pomiń pamięć podręczną
 */
export async function pobierzPremieryVod(klucz, odswiez) {
  const biezacy = znacznik();
  const pamiec = wczytajPamiec();
  if (!odswiez && pamiec.znacznik === biezacy && Date.now() - pamiec.czas < WAZNOSC) return;
  const [wkrotce, nowosci] = await Promise.all([pobierzWkrotce(klucz), pobierzNowosci(klucz)]);
  const pelna = wkrotce.pelna && nowosci.pelna;
  if (!pelna && pamiec.znacznik === biezacy && pamiec.czas) return; // niepełny wynik nie zastępuje pełnego
  try {
    // Niepełny wynik pokazujemy, ale bez daty ważności, więc następne otwarcie spróbuje ponownie.
    localStorage.setItem(KLUCZ_PAMIECI, JSON.stringify({ znacznik: biezacy, czas: pelna ? Date.now() : 0, wkrotce: wkrotce.filmy, nowosci: nowosci.filmy }));
  } catch (e) {
    console.debug("CineLog: brak miejsca na pamięć premier VOD", e);
  }
}

/**
 * Premiery VOD z pamięci podręcznej (bez zapytań), tylko z platform zaznaczonych w ustawieniach.
 * @param {Set<number>} pominiete identyfikatory TMDb filmów pokazanych już w innej sekcji
 * @returns {{wkrotce: object[], nowosci: object[], terminy: object[]}} `terminy` to wszystkie zapowiedzi,
 *   także filmów, które są już w bibliotece
 */
export function premieryVod(pominiete) {
  const pamiec = wczytajPamiec();
  const mojKraj = pamiec.znacznik.startsWith(`${state.userVodCountry}|`);
  const wybierz = (filmy) => (mojKraj ? filmy : []).filter(f => !f.serwis || platformy().includes(f.serwis));
  const nowe = (filmy) => filmy.filter(f => !pominiete.has(f.tmdb_id) && !state.movies.some(m => taSamaPozycja(m, f)));

  const terminy = wybierz(pamiec.wkrotce).filter(f => f.release_date >= dataZa(0));
  const wkrotce = nowe(terminy).slice(0, LIMIT);
  const zapowiedziane = new Set(wkrotce.map(f => f.tmdb_id));
  const nowosci = nowe(wybierz(pamiec.nowosci)).filter(f => f.release_date <= dataZa(0) && !zapowiedziane.has(f.tmdb_id)).slice(0, LIMIT);
  return { wkrotce, nowosci, terminy };
}
