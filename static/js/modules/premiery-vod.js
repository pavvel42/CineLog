// ==========================================================================
// CineLog - premiery VOD: zapowiedzi i nowości na platformach użytkownika oraz ich wspólna pamięć
// Wyniki są w osobnym kluczu localStorage, poza biblioteką i kopią na Dysku.
// ==========================================================================

import { state, poKilkaNaraz, taSamaPozycja } from './state.js';
import { getUserLanguage } from './vod.js';
import { CYFROWA, ZAPYTAN_NARAZ, dataZa, zTmdb, zeSzczegolami, skrot, platformy, idMoichPlatform, mojaPlatforma, terminVod, minionaDataVod } from './terminy-tmdb.js';
import { pobierzDebiuty, pobierzNoweSeriale, pobierzPowroty } from './premiery-seriali.js';

const KLUCZ_PAMIECI = "cinelog_premiery_vod";
const WERSJA_PAMIECI = 2; // 2: doszły seriale
const WAZNOSC = 12 * 3_600_000;
const DNI_NAPRZOD = 60;
const DNI_NOWOSCI = 45;
const LIMIT = 12;
// Kraje z najpełniejszymi datami cyfrowymi w TMDb: stąd bierzemy kandydatów, których w danych krajowych brakuje.
const KRAJE_ZRODLOWE = ["US", "GB", "DE"];

const znacznik = () => [state.userVodCountry, getUserLanguage(), ...[...platformy()].sort()].join("|");

const PUSTA = { znacznik: "", czas: 0, wkrotce: [], nowosci: [], debiuty: [], noweSeriale: [], powroty: [] };

function wczytajPamiec() {
  try {
    const p = JSON.parse(localStorage.getItem(KLUCZ_PAMIECI) || "{}");
    return p.wersja === WERSJA_PAMIECI ? { ...PUSTA, ...p } : PUSTA;
  } catch (e) {
    console.debug("CineLog: nieczytelna pamięć premier VOD", e);
    return PUSTA;
  }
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
  const { pelna, pozycje } = await zeSzczegolami(listy, klucz, "movie");
  return {
    pelna,
    pozycje: pozycje.flatMap(f => {
      const t = terminVod(f);
      return t && t.data <= dataZa(DNI_NAPRZOD) ? [{ ...skrot(f), release_date: t.data, serwis: t.serwis, swiatowa: t.swiatowa }] : [];
    })
  };
}

async function pobierzNowosci(klucz) {
  const id = idMoichPlatform();
  if (!id.length) return { pelna: true, pozycje: [] };
  const lista = await zTmdb("discover/movie", klucz, {
    watch_region: state.userVodCountry,
    with_watch_monetization_types: "flatrate",
    with_watch_providers: id.join("|"),
    "primary_release_date.gte": dataZa(-DNI_NOWOSCI),
    "primary_release_date.lte": dataZa(0),
    sort_by: "popularity.desc",
    include_adult: "false"
  });
  const { pelna, pozycje } = await zeSzczegolami([lista], klucz, "movie");
  return {
    pelna,
    pozycje: pozycje.flatMap(f => {
      const serwis = mojaPlatforma(f.dostawcy);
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
  const [wkrotce, nowosci, debiuty, noweSeriale, powroty] = await Promise.all(
    [pobierzWkrotce, pobierzNowosci, pobierzDebiuty, pobierzNoweSeriale, pobierzPowroty].map(pobierz => pobierz(klucz))
  );
  const pelna = [wkrotce, nowosci, debiuty, noweSeriale, powroty].every(w => w.pelna);
  if (!pelna && pamiec.znacznik === biezacy && pamiec.czas) return; // niepełny wynik nie zastępuje pełnego
  try {
    localStorage.setItem(KLUCZ_PAMIECI, JSON.stringify({
      wersja: WERSJA_PAMIECI,
      znacznik: biezacy,
      czas: pelna ? Date.now() : 0, // niepełny wynik pokazujemy, ale następne otwarcie spróbuje ponownie
      wkrotce: wkrotce.pozycje,
      nowosci: nowosci.pozycje,
      debiuty: debiuty.pozycje,
      noweSeriale: noweSeriale.pozycje,
      powroty: powroty.pozycje
    }));
  } catch (e) {
    console.debug("CineLog: brak miejsca na pamięć premier VOD", e);
  }
}

/**
 * Premiery VOD z pamięci podręcznej (bez zapytań), tylko z platform zaznaczonych w ustawieniach.
 * @param {Set<number>} pominiete identyfikatory TMDb filmów pokazanych już w innej sekcji
 * @returns {{wkrotce: object[], nowosci: object[], terminy: object[], debiuty: object[], noweSeriale: object[], powroty: object[]}}
 *   `terminy` to wszystkie zapowiedzi filmów, także tych z biblioteki; `powroty` to obejrzane seriale z datą nowego odcinka
 */
export function premieryVod(pominiete) {
  const pamiec = wczytajPamiec();
  const mojKraj = pamiec.znacznik.startsWith(`${state.userVodCountry}|`);
  const wybierz = (pozycje) => (mojKraj ? pozycje : []).filter(f => !f.serwis || platformy().includes(f.serwis));
  const nowe = (pozycje, biblioteka) => pozycje.filter(f => !biblioteka.some(m => taSamaPozycja(m, f)));
  const przed = (f) => f.release_date >= dataZa(0);
  const po = (f) => f.release_date <= dataZa(0);

  const terminy = wybierz(pamiec.wkrotce).filter(przed);
  const wkrotce = nowe(terminy, state.movies).filter(f => !pominiete.has(f.tmdb_id)).slice(0, LIMIT);
  const zapowiedziane = new Set([...pominiete, ...wkrotce.map(f => f.tmdb_id)]);
  const nowosci = nowe(wybierz(pamiec.nowosci), state.movies).filter(f => po(f) && !zapowiedziane.has(f.tmdb_id)).slice(0, LIMIT);

  const debiuty = nowe(wybierz(pamiec.debiuty), state.shows).filter(przed).slice(0, LIMIT);
  const zadebiutuja = new Set(debiuty.map(f => f.tmdb_id));
  const noweSeriale = nowe(wybierz(pamiec.noweSeriale), state.shows).filter(f => po(f) && !zadebiutuja.has(f.tmdb_id)).slice(0, LIMIT);
  return { wkrotce, nowosci, terminy, debiuty, noweSeriale, powroty: pamiec.powroty.filter(przed) };
}
