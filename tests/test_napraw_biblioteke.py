"""Testy naprawy i audytu identyfikatorów TMDb w bibliotece CineLog.

Reguły dopasowania są celowo identyczne jak w aplikacji (wybierzTrafienieWTmdb
w static/js/modules/state.js): tytuł (lub tytuł oryginalny) musi się zgadzać,
rok nie może się różnić o więcej niż 1, a gdy rok jest nieznany i kandydatów
jest kilku — nie zgadujemy.
"""

from __future__ import annotations

import importlib.util
import json
import pathlib

import pytest

SCIEZKA = pathlib.Path(__file__).resolve().parent.parent / "scripts" / "napraw_biblioteke.py"


def _wczytaj():
    spec = importlib.util.spec_from_file_location("napraw_biblioteke", SCIEZKA)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def naprawa():
    return _wczytaj()


# --- atrapa klienta TMDb ---------------------------------------------------


class AtrapaTMDb:
    """Klient odpowiadający na /search/* i /*/<id> według zadanych słowników."""

    def __init__(self, szczegoly: dict | None = None, wyniki: dict | None = None, szczegoly_en: dict | None = None):
        self.szczegoly = szczegoly or {}      # ("tv"|"movie", "2316") -> dict | None
        self.wyniki = wyniki or {}            # ("tv"|"movie", "Biuro") -> lista wyników
        self.szczegoly_en = szczegoly_en or {}  # to samo, ale dla zapytań language=en-US
        self.zapytania: list[str] = []

    def pobierz(self, path, params=None):
        params = params or {}
        self.zapytania.append(path)
        if path.startswith("/search/"):
            rodzaj = path.split("/")[2]
            return {"results": self.wyniki.get((rodzaj, params.get("query")), [])}
        czesci = path.strip("/").split("/")
        rodzaj, identyfikator = czesci[0], czesci[1]
        klucz = (rodzaj, str(identyfikator))
        if params.get("language") == "en-US":
            return self.szczegoly_en.get(klucz) or self.szczegoly.get(klucz)
        return self.szczegoly.get(klucz)


# --- dopasowanie -----------------------------------------------------------


def test_wybierze_wersje_zgodna_z_rokiem(naprawa):
    wyniki = [
        {"id": 309130, "name": "激战黄土岭", "original_name": "激战黄土岭", "first_air_date": "1995-01-01"},
        {"id": 2996, "name": "Biuro", "original_name": "The Office", "first_air_date": "2001-07-09"},
        {"id": 2316, "name": "Biuro", "original_name": "The Office", "first_air_date": "2005-03-24"},
    ]
    trafienie = naprawa.wybierz_trafienie_tmdb(wyniki, "Biuro", "2005")
    assert trafienie and trafienie["id"] == 2316


def test_odrzuci_obcy_tytul(naprawa):
    wyniki = [{"id": 309130, "name": "激战黄土岭", "original_name": "激战黄土岭", "first_air_date": "1995-01-01"}]
    assert naprawa.wybierz_trafienie_tmdb(wyniki, "Biuro", "2005") is None


def test_bez_roku_nie_zgaduje_miedzy_wersjami(naprawa):
    wyniki = [
        {"id": 2316, "name": "Biuro", "original_name": "The Office", "first_air_date": "2005-03-24"},
        {"id": 2996, "name": "Biuro", "original_name": "The Office", "first_air_date": "2001-07-09"},
    ]
    assert naprawa.wybierz_trafienie_tmdb(wyniki, "Biuro", "") is None


def test_bez_roku_jeden_kandydat_jest_ok(naprawa):
    wyniki = [{"id": 2316, "name": "Biuro", "original_name": "The Office", "first_air_date": "2005-03-24"}]
    trafienie = naprawa.wybierz_trafienie_tmdb(wyniki, "Biuro", "")
    assert trafienie and trafienie["id"] == 2316


def test_film_dopasuje_po_tytule_oryginalnym(naprawa):
    wyniki = [{"id": 597, "title": "Titanic", "original_title": "Titanic", "release_date": "1997-11-18"}]
    trafienie = naprawa.wybierz_trafienie_tmdb(wyniki, "Titanic", "1997")
    assert trafienie and trafienie["id"] == 597


# --- naprawa wpisów --------------------------------------------------------


def _serial(**nadpisz):
    wpis = {
        "uuid": "s-1",
        "title": "Biuro",
        "year": "2005",
        "tmdb_id": "309130",
        "poster_url": "https://image.tmdb.org/t/p/w500/zly.jpg",
        "total_seasons": 1,
        "total_episodes": None,
        "series_status": None,
        "in_production": None,
        "episodes_watched": [{"season": 1, "episode": 1}],
        "watched_count": 1,
        "status": "watching",
        "rating": 4,
        "created_at": "2026-01-01 10:00:00",
        "updated_at": "2026-01-02 10:00:00",
    }
    wpis.update(nadpisz)
    return wpis


def _trafienie_biuro():
    return [{"id": 2316, "name": "Biuro", "original_name": "The Office", "first_air_date": "2005-03-24"}]


def _szczegoly_biuro():
    return {
        "id": 2316,
        "name": "Biuro",
        "original_name": "The Office",
        "first_air_date": "2005-03-24",
        "poster_path": "/dobry.jpg",
        "number_of_seasons": 9,
        "number_of_episodes": 186,
        "status": "Ended",
        "in_production": False,
        "overview": "opis",
        "genres": [{"name": "Komedia"}],
        "seasons": [{"season_number": 1, "episode_count": 6}],
    }


def test_naprawi_zly_identyfikator_serialu(naprawa):
    klient = AtrapaTMDb(
        szczegoly={("tv", "309130"): {"id": 309130, "name": "激战黄土岭", "first_air_date": "1995-01-01"},
                   ("tv", "2316"): _szczegoly_biuro()},
        wyniki={("tv", "Biuro"): _trafienie_biuro()},
    )
    wpis = _serial()
    zmiany = naprawa.przetworz_wpis(wpis, "serial", klient, naprawiaj=True)

    assert str(wpis["tmdb_id"]) == "2316"
    assert any(z["pole"] == "tmdb_id" and z["stare"] == "309130" and z["nowe"] == "2316" for z in zmiany)


def test_usunie_zly_identyfikator_gdy_brak_pewnego_trafienia(naprawa):
    klient = AtrapaTMDb(
        szczegoly={("tv", "309130"): {"id": 309130, "name": "激战黄土岭", "first_air_date": "1995-01-01"}},
        wyniki={("tv", "Biuro"): [{"id": 999, "name": "Inny serial", "first_air_date": "1995-01-01"}]},
    )
    wpis = _serial()
    zmiany = naprawa.przetworz_wpis(wpis, "serial", klient, naprawiaj=True)

    assert not wpis["tmdb_id"], "obcy identyfikator musi zostać usunięty"
    assert any(z["pole"] == "tmdb_id" and z["nowe"] is None for z in zmiany)


def test_nie_rusza_danych_uzytkownika(naprawa):
    klient = AtrapaTMDb(
        szczegoly={("tv", "2316"): _szczegoly_biuro()},
        wyniki={("tv", "Biuro"): _trafienie_biuro()},
    )
    wpis = _serial(tmdb_id="2316")
    przed = json.dumps(wpis, sort_keys=True, ensure_ascii=False)
    naprawa.przetworz_wpis(wpis, "serial", klient, naprawiaj=True)
    po = json.loads(przed)
    for pole in ("episodes_watched", "watched_count", "status", "rating", "created_at", "updated_at", "uuid", "title"):
        assert wpis[pole] == po[pole], f"pole użytkownika {pole} zostało zmienione"


def test_dopelni_puste_metadane_po_naprawie(naprawa):
    klient = AtrapaTMDb(
        szczegoly={("tv", "309130"): None, ("tv", "2316"): _szczegoly_biuro()},
        wyniki={("tv", "Biuro"): _trafienie_biuro()},
    )
    wpis = _serial(tmdb_id="309130", poster_url="", total_seasons=None, total_episodes=None)
    naprawa.przetworz_wpis(wpis, "serial", klient, naprawiaj=True)

    assert wpis["poster_url"].endswith("/dobry.jpg"), "plakat po zmianie identyfikatora musi pochodzić z właściwego serialu"
    assert wpis["total_seasons"] == 9
    assert wpis["total_episodes"] == 186


def test_nie_nadpisuje_istniejacych_wartosci(naprawa):
    klient = AtrapaTMDb(
        szczegoly={("tv", "2316"): _szczegoly_biuro()},
        wyniki={("tv", "Biuro"): _trafienie_biuro()},
    )
    wpis = _serial(tmdb_id="2316", poster_url="https://image.tmdb.org/t/p/w500/moj.jpg", total_seasons=9)
    naprawa.przetworz_wpis(wpis, "serial", klient, naprawiaj=True)

    assert wpis["poster_url"].endswith("/moj.jpg")
    assert wpis["total_seasons"] == 9


def test_w_trybie_audytu_nic_nie_zmienia(naprawa):
    klient = AtrapaTMDb(
        szczegoly={("tv", "309130"): {"id": 309130, "name": "激战黄土岭", "first_air_date": "1995-01-01"}},
        wyniki={("tv", "Biuro"): _trafienie_biuro()},
    )
    wpis = _serial()
    przed = json.dumps(wpis, sort_keys=True, ensure_ascii=False)
    zmiany = naprawa.przetworz_wpis(wpis, "serial", klient, naprawiaj=False)

    assert json.dumps(wpis, sort_keys=True, ensure_ascii=False) == przed
    assert zmiany, "audyt musi mimo to zgłosić planowaną zmianę"


def test_uzupelni_brakujacy_identyfikator(naprawa):
    klient = AtrapaTMDb(
        szczegoly={("movie", "597"): {"id": 597, "title": "Titanic", "release_date": "1997-11-18", "poster_path": "/t.jpg"}},
        wyniki={("movie", "Titanic"): [{"id": 597, "title": "Titanic", "release_date": "1997-11-18"}]},
    )
    wpis = {"uuid": "m-1", "title": "Titanic", "release_date": "1997-11-18", "poster_url": ""}
    naprawa.przetworz_wpis(wpis, "film", klient, naprawiaj=True)

    assert str(wpis["tmdb_id"]) == "597"
    assert wpis["poster_url"].endswith("/t.jpg")


# --- historia oglądania jako kontrargument -----------------------------------


def test_odrzuci_serial_krotszy_niz_obejrzana_historia(naprawa):
    """„The Border (2014)” z 2 obejrzanymi sezonami to nie jednoodcinkowy serial z 2013 roku."""
    klient = AtrapaTMDb(
        szczegoly={("tv", "14958"): {"id": 14958, "name": "The Border", "first_air_date": "2008-01-07"},
                   ("tv", "100282"): {"id": 100282, "name": "The Border", "first_air_date": "2013-12-03",
                                      "number_of_seasons": 1, "number_of_episodes": 1,
                                      "seasons": [{"season_number": 1, "episode_count": 1}]}},
        wyniki={("tv", "The Border"): [{"id": 100282, "name": "The Border", "first_air_date": "2013-12-03"}]},
    )
    wpis = _serial(title="The Border (2014)", year=None, tmdb_id="14958", total_episodes=38,
                   episodes_watched=[{"season": s, "episode": e} for s in (1, 2) for e in range(1, 7)])
    zmiany = naprawa.przetworz_wpis(wpis, "serial", klient, naprawiaj=True)

    assert wpis["tmdb_id"] is None, "nie wolno podstawić produkcji, która nie mieści obejrzanych odcinków"
    assert wpis["total_episodes"] == 38
    assert any("obejrzan" in z.get("opis", "") for z in zmiany)


# --- dokładanie gatunku i czasu trwania do eksportu -------------------------


def _titanic():
    return {"id": 597, "title": "Titanic", "release_date": "1997-11-18", "poster_path": "/t.jpg",
            "runtime": 194, "genres": [{"name": "Dramat"}, {"name": "Romans"}], "overview": "opis"}


def test_eksport_dostaje_gatunek_i_czas_ktorych_wpis_nie_mial(naprawa):
    klient = AtrapaTMDb(
        szczegoly={("movie", "597"): _titanic()},
        wyniki={("movie", "Titanic"): [{"id": 597, "title": "Titanic", "release_date": "1997-11-18"}]},
    )
    wpis = {"uuid": "m-1", "title": "Titanic", "release_date": "1997-11-18", "poster_url": "x"}
    naprawa.przetworz_wpis(wpis, "film", klient, naprawiaj=True, dokladaj=True)

    assert wpis["genre"] == "Dramat, Romans"
    assert wpis["runtime"] == 194
    assert "plot" not in wpis, "dokładamy tylko gatunek i czas trwania"


def test_bez_dokladania_ksztalt_wpisu_zostaje(naprawa):
    klient = AtrapaTMDb(szczegoly={("movie", "597"): _titanic()})
    wpis = {"uuid": "m-1", "title": "Titanic", "release_date": "1997-11-18", "tmdb_id": "597"}
    naprawa.przetworz_wpis(wpis, "film", klient, naprawiaj=True)

    assert "genre" not in wpis and "runtime" not in wpis


@pytest.mark.parametrize("pola, oczekiwane", [
    ({"episode_run_time": [22]}, 22),
    ({"episode_run_time": [], "last_episode_to_air": {"runtime": 51}}, 51),
    ({"episode_run_time": [], "last_episode_to_air": None}, None),
])
def test_czas_odcinka_serialu(naprawa, pola, oczekiwane):
    klient = AtrapaTMDb(szczegoly={("tv", "2316"): {**_szczegoly_biuro(), **pola}})
    wpis = _serial(tmdb_id="2316")
    naprawa.przetworz_wpis(wpis, "serial", klient, naprawiaj=True, dokladaj=True)

    assert wpis.get("runtime") == oczekiwane
    assert wpis["genre"] == "Komedia"


def test_dokladanie_nie_nadpisuje_wartosci_uzytkownika(naprawa):
    klient = AtrapaTMDb(szczegoly={("movie", "597"): _titanic()})
    wpis = {"uuid": "m-1", "title": "Titanic", "release_date": "1997-11-18", "tmdb_id": "597",
            "genre": "Katastroficzny", "runtime": "195 min"}
    naprawa.przetworz_wpis(wpis, "film", klient, naprawiaj=True, dokladaj=True)

    assert wpis["genre"] == "Katastroficzny" and wpis["runtime"] == "195 min"


# --- sygnały dopisane przez użytkownika w tytule ---------------------------


def test_czysci_tytul_i_czyta_z_niego_rok(naprawa):
    assert naprawa.rok_z_tytulu("Maniac (2018)") == "2018"
    assert naprawa.tytul_do_dopasowania("Maniac (2018)") == "Maniac"
    assert naprawa.tytul_do_dopasowania("Scenes From A Marriage (US)") == "Scenes From A Marriage"
    assert naprawa.rok_z_tytulu("Lie to Me") is None


def test_rok_z_tytulu_rozstrzyga_miedzy_wersjami(naprawa):
    wyniki = [
        {"id": 1, "name": "Maniac", "original_name": "Maniac", "first_air_date": "1974-01-01"},
        {"id": 2, "name": "Maniac", "original_name": "Maniac", "first_air_date": "2018-09-21"},
    ]
    trafienie = naprawa.wybierz_trafienie_tmdb(wyniki, "Maniac (2018)", "")
    assert trafienie and trafienie["id"] == 2


def test_dopisek_kraju_wybierze_wersje_amerykanska(naprawa):
    wyniki = [
        {"id": 1, "name": "Scenes From A Marriage", "original_name": "Scener ur ett äktenskap",
         "first_air_date": "1973-01-01", "original_language": "sv"},
        {"id": 2, "name": "Scenes From A Marriage", "original_name": "Scenes From A Marriage",
         "first_air_date": "2021-09-12", "original_language": "en"},
    ]
    trafienie = naprawa.wybierz_trafienie_tmdb(wyniki, "Scenes From A Marriage (US)", "")
    assert trafienie and trafienie["id"] == 2


def test_wpis_z_rokiem_w_tytule_naprawia_identyfikator(naprawa):
    klient = AtrapaTMDb(
        szczegoly={("tv", "354735"): {"id": 354735, "name": "Inny serial", "first_air_date": "2000-01-01"},
                   ("tv", "90123"): {"id": 90123, "name": "Maniac", "first_air_date": "2018-09-21",
                                     "number_of_seasons": 1, "number_of_episodes": 10}},
        wyniki={("tv", "Maniac"): [
            {"id": 11, "name": "Maniac", "original_name": "Maniac", "first_air_date": "1974-01-01"},
            {"id": 90123, "name": "Maniac", "original_name": "Maniac", "first_air_date": "2018-09-21"},
        ]},
    )
    wpis = _serial(title="Maniac (2018)", year="", tmdb_id="354735")
    naprawa.przetworz_wpis(wpis, "serial", klient, naprawiaj=True)

    assert str(wpis["tmdb_id"]) == "90123", "rok z tytułu musi rozstrzygnąć na rzecz serialu z 2018"


def test_nie_kasuje_poprawnego_id_o_polskiej_nazwie(naprawa):
    """„The Office (US)” ma w TMDb po polsku nazwę „Biuro” — identyfikator jest poprawny."""
    klient = AtrapaTMDb(
        szczegoly={("tv", "2316"): {"id": 2316, "name": "Biuro", "original_name": "The Office",
                                     "first_air_date": "2005-03-24"}},
        szczegoly_en={("tv", "2316"): {"id": 2316, "name": "The Office", "original_name": "The Office"}},
    )
    wpis = _serial(title="The Office (US)", year="2005", tmdb_id="2316")
    zmiany = naprawa.przetworz_wpis(wpis, "serial", klient, naprawiaj=True)

    assert str(wpis["tmdb_id"]) == "2316"
    assert not [z for z in zmiany if z["pole"] == "tmdb_id"], "poprawny identyfikator nie może być ruszany"


def test_nie_kasuje_poprawnego_id_gdy_tytul_angielski(naprawa):
    """„Money Heist” w TMDb to „Dom z papieru” / „La casa de papel” — weryfikacja po angielsku ratuje wpis."""
    klient = AtrapaTMDb(
        szczegoly={("tv", "71446"): {"id": 71446, "name": "Dom z papieru", "original_name": "La casa de papel",
                                      "first_air_date": "2017-05-02"}},
        szczegoly_en={("tv", "71446"): {"id": 71446, "name": "Money Heist", "original_name": "La casa de papel"}},
    )
    wpis = _serial(title="Money Heist", year="2017", tmdb_id="71446")
    zmiany = naprawa.przetworz_wpis(wpis, "serial", klient, naprawiaj=True)

    assert str(wpis["tmdb_id"]) == "71446"
    assert not [z for z in zmiany if z["pole"] == "tmdb_id"]


def test_zgodny_tytul_ale_inny_rok_to_nadal_zly_identyfikator(naprawa):
    """„Lost in Space (2018)" z identyfikatorem serialu z 1965 ma zgodny tytuł, a jest zły."""
    klient = AtrapaTMDb(
        szczegoly={
            ("tv", "3051"): {"id": 3051, "name": "Zagubieni w kosmosie", "original_name": "Lost in Space",
                             "first_air_date": "1965-09-15"},
            ("tv", "75758"): {"id": 75758, "name": "Zagubieni w kosmosie", "original_name": "Lost in Space",
                              "first_air_date": "2018-04-13"},
        },
        szczegoly_en={("tv", "3051"): {"id": 3051, "name": "Lost in Space", "original_name": "Lost in Space"}},
        wyniki={("tv", "Lost in Space"): [
            {"id": 3051, "name": "Lost in Space", "original_name": "Lost in Space", "first_air_date": "1965-09-15"},
            {"id": 75758, "name": "Lost in Space", "original_name": "Lost in Space", "first_air_date": "2018-04-13"},
        ]},
    )
    wpis = _serial(title="Lost in Space (2018)", year="", tmdb_id="3051")
    naprawa.przetworz_wpis(wpis, "serial", klient, naprawiaj=True)

    assert str(wpis["tmdb_id"]) == "75758"


def test_nie_kasuje_id_gdy_tmdb_nie_zna_tytulu_w_zadnym_jezyku(naprawa):
    """„Women of Mafia” — TMDb zna ten serial jako „Kobiety mafii”, wyszukiwanie tytułu nic nie zwraca."""
    klient = AtrapaTMDb(
        szczegoly={("tv", "79878"): {"id": 79878, "name": "Kobiety mafii", "original_name": "Kobiety mafii",
                                     "first_air_date": "2018-04-27"}},
        szczegoly_en={("tv", "79878"): {"id": 79878, "name": "Kobiety mafii", "original_name": "Kobiety mafii"}},
    )
    wpis = _serial(title="Women of Mafia", year="2018", tmdb_id="79878")
    zmiany = naprawa.przetworz_wpis(wpis, "serial", klient, naprawiaj=True)

    assert str(wpis["tmdb_id"]) == "79878", "brak kontrargumentu = nie kasujemy identyfikatora"
    assert not [z for z in zmiany if z["pole"] == "tmdb_id"]


def test_obsluguje_dopisek_po_w_tytule(naprawa):
    """„Marked (PO)” — identyfikator poprawny, zgodna nazwa angielska po oczyszczeniu tytułu."""
    klient = AtrapaTMDb(
        szczegoly={("tv", "293808"): {"id": 293808, "name": "Wybór matki", "original_name": "Marked",
                                      "first_air_date": "2025-04-02"}},
        szczegoly_en={("tv", "293808"): {"id": 293808, "name": "Marked", "original_name": "Marked"}},
    )
    wpis = _serial(title="Marked (PO)", year="2025", tmdb_id="293808")
    zmiany = naprawa.przetworz_wpis(wpis, "serial", klient, naprawiaj=True)

    assert str(wpis["tmdb_id"]) == "293808"
    assert not [z for z in zmiany if z["pole"] == "tmdb_id"]


# --- przypadki z prawdziwej biblioteki -------------------------------------


def test_dopasuje_tytul_w_innym_alfabecie(naprawa):
    wyniki = [
        {"id": 842675, "title": "Wędrująca Ziemia 2", "original_title": "流浪地球2", "release_date": "2019-12-22"},
        {"id": 535167, "title": "Wędrująca Ziemia", "original_title": "流浪地球", "release_date": "2019-02-05"},
    ]
    trafienie = naprawa.wybierz_trafienie_tmdb(wyniki, "流浪地球", "2019")
    assert trafienie and trafienie["id"] == 535167


def test_bez_roku_wybierze_wersje_zdecydowanie_najbardziej_znana(naprawa):
    wyniki = [
        {"id": 9320, "title": "The Avengers", "release_date": "1998-08-13", "vote_count": 830},
        {"id": 24428, "title": "The Avengers", "release_date": "2012-04-25", "vote_count": 39762},
    ]
    trafienie = naprawa.wybierz_trafienie_tmdb(wyniki, "The Avengers", None)
    assert trafienie and trafienie["id"] == 24428


def test_bez_roku_nie_zgaduje_gdy_wersje_sa_podobnie_znane(naprawa):
    wyniki = [
        {"id": 1, "title": "Dune", "release_date": "1984-12-14", "vote_count": 3000},
        {"id": 2, "title": "Dune", "release_date": "2021-09-15", "vote_count": 15544},
    ]
    assert naprawa.wybierz_trafienie_tmdb(wyniki, "Dune", None) is None


def test_szuka_po_angielsku_gdy_polskie_wyniki_nie_pasuja(naprawa):
    class Dwujezyczna(AtrapaTMDb):
        def pobierz(self, path, params=None):
            if path == "/search/movie":
                tytul = "Clergy" if (params or {}).get("language") == "en-US" else "Kler"
                return {"results": [{"id": 547491, "title": tytul, "original_title": "Kler", "release_date": "2018-09-28"}]}
            return super().pobierz(path, params)

    wpis = {"uuid": "f", "title": "Clergy", "release_date": "2018-09-19"}
    naprawa.przetworz_wpis(wpis, "film", Dwujezyczna({("movie", "547491"): {"title": "Kler", "runtime": 133}}),
                           naprawiaj=True, dokladaj=True)
    assert (wpis["tmdb_id"], wpis["runtime"]) == ("547491", 133)


MARCO_POLO = {
    ("tv", "6479"): {"name": "Marco Polo", "first_air_date": "1982-12-05", "number_of_seasons": 1, "number_of_episodes": 8},
    ("tv", "60699"): {"name": "Marco Polo", "first_air_date": "2014-12-12", "number_of_seasons": 2, "number_of_episodes": 20},
    ("tv", "207158"): {"name": "Marco Polo", "first_air_date": "2007-03-19", "number_of_seasons": 1, "number_of_episodes": 2},
}


def _marco_polo_wpis():
    return {"uuid": "mp", "title": "Marco Polo", "tmdb_id": "6479", "total_episodes": 8,
            "episodes_watched": [{"season": s, "episode": e} for s in (1, 2) for e in range(1, 11)]}


def test_identyfikator_tvdb_wskazuje_wlasciwy_serial(naprawa):
    """„Marco Polo” z 1982 r. ma zgodny tytuł, ale TVTime zapisał identyfikator TVDB serialu z 2014 r."""
    klient = AtrapaTMDb({**MARCO_POLO, ("find", "266091"): {"tv_results": [{"id": 60699}]}})
    wpis = {**_marco_polo_wpis(), "show_id": "266091"}
    naprawa.przetworz_wpis(wpis, "serial", klient, naprawiaj=True)
    assert (wpis["tmdb_id"], wpis["total_episodes"]) == ("60699", 20)
    assert len(wpis["episodes_watched"]) == 20


@pytest.mark.parametrize("znalezione", [[], [{"id": 60699}, {"id": 207158}]])
def test_bez_jednoznacznego_tvdb_dziala_dopasowanie_po_tytule(naprawa, znalezione):
    klient = AtrapaTMDb({**MARCO_POLO, ("find", "266091"): {"tv_results": znalezione}})
    wpis = {**_marco_polo_wpis(), "show_id": "266091"}
    assert naprawa.przetworz_wpis(wpis, "serial", klient, naprawiaj=True) == []
    assert wpis["tmdb_id"] == "6479"


def test_wskazany_recznie_identyfikator_wygrywa_z_dopasowaniem(naprawa, tmp_path):
    plik, wynik = tmp_path / "baza.json", tmp_path / "wynik.json"
    plik.write_text(json.dumps({"movies": [
        {"uuid": "a4", "title": "Avatar 4", "status": "watchlist", "release_date": "2026-12-18"},
        {"uuid": "pm", "title": "पैड मैन", "status": "watched", "release_date": "2018-02-09", "rating": 4},
    ], "shows": []}), encoding="utf-8")
    klient = AtrapaTMDb({("movie", "216527"): {"title": "Avatar 4", "release_date": "2999-12-19"},
                         ("movie", "447856"): {"title": "Pad Man", "release_date": "2018-02-10", "runtime": 140}},
                        {("movie", "पैड मैन"): [{"id": 1, "title": "Coś innego"}]})
    naprawa.uruchom(plik, klient, naprawiaj=True, plik_wyjscia=wynik, workers=1, z_filmami=True, lustro=None,
                    dokladaj=True, wskazane={"a4": "216527", "pm": "447856"})
    avatar, pad_man = json.loads(wynik.read_text(encoding="utf-8"))["movies"]
    # film z listy do obejrzenia dostaje aktualną datę premiery, obejrzany zachowuje swoją
    assert (avatar["tmdb_id"], avatar["release_date"]) == ("216527", "2999-12-19")
    assert (pad_man["tmdb_id"], pad_man["runtime"], pad_man["release_date"], pad_man["rating"]) == ("447856", 140, "2018-02-09", 4)


def test_wskazanie_nieznanego_wpisu_jest_bledem(naprawa, tmp_path):
    plik = tmp_path / "baza.json"
    plik.write_text(json.dumps({"movies": [], "shows": []}), encoding="utf-8")
    with pytest.raises(SystemExit):
        naprawa.uruchom(plik, AtrapaTMDb(), naprawiaj=True, plik_wyjscia=None, workers=1, z_filmami=True,
                        lustro=None, wskazane={"brak": "1"})


def test_dokladny_rok_wygrywa_z_sasiednim(naprawa):
    wyniki = [
        {"id": 999205, "title": "Jacht", "original_title": "Stowaway", "release_date": "2022-08-31", "vote_count": 107},
        {"id": 943065, "title": "Stowaway", "original_title": "Stowaway", "release_date": "2021-10-28", "vote_count": 0},
        {"id": 559581, "title": "Pasażer nr 4", "original_title": "Stowaway", "release_date": "2021-06-24", "vote_count": 724},
    ]
    trafienie = naprawa.wybierz_trafienie_tmdb(wyniki, "Stowaway", "2021")
    assert trafienie and trafienie["id"] == 559581


def test_zaslepka_bez_daty_nie_pasuje_do_wpisu_z_rokiem(naprawa):
    zaslepka = {"id": 1556497, "title": "Precious", "original_title": "Precious", "release_date": "", "vote_count": 0}
    assert naprawa.wybierz_trafienie_tmdb([zaslepka], "Precious", "2009") is None


def test_szuka_po_angielsku_gdy_polskie_trafienie_ma_sasiedni_rok(naprawa):
    """„One Last Deal” (2019) to fiński „Tuntematon mestari”, widoczny pod tym tytułem tylko po angielsku."""
    inny = {"id": 880882, "title": "One Last Deal", "original_title": "One Last Deal", "release_date": "2020-09-15"}

    class Dwujezyczna(AtrapaTMDb):
        def pobierz(self, path, params=None):
            if path == "/search/movie":
                tytul = "One Last Deal" if (params or {}).get("language") == "en-US" else "Ostatni układ"
                return {"results": [inny, {"id": 478502, "title": tytul, "original_title": "Tuntematon mestari",
                                           "release_date": "2019-01-04"}]}
            return super().pobierz(path, params)

    wpis = {"uuid": "old", "title": "One Last Deal", "release_date": "2019-01-04"}
    naprawa.przetworz_wpis(wpis, "film", Dwujezyczna({("movie", "478502"): {"title": "Ostatni układ", "runtime": 95}}),
                           naprawiaj=True, dokladaj=True)
    assert wpis["tmdb_id"] == "478502"


def test_znany_film_wygrywa_z_nieznanym_imiennikiem_z_dokladnego_roku(naprawa):
    wyniki = [
        {"id": 1298185, "title": "COCO", "original_title": "COCO", "release_date": "2018-06-04", "vote_count": 0},
        {"id": 354912, "title": "Coco", "original_title": "Coco", "release_date": "2017-10-27", "vote_count": 21408},
    ]
    trafienie = naprawa.wybierz_trafienie_tmdb(wyniki, "Coco", "2018")
    assert trafienie and trafienie["id"] == 354912
