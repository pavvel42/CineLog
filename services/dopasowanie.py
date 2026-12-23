"""Wspólne dopasowanie wyniku wyszukiwania do wpisu (TMDb).

Ta sama klasa błędu co w aplikacji: źródło zwraca listę wyników posortowaną „po
trafności", a kod brał pierwszy z brzegu — przez co kontynuacja serialu dostawała
opis i odcinki innej produkcji („Biuro" → chiński serial z 1995).

Reguła jest lustrem `wybierzTrafienieWTmdb` z `static/js/modules/state.js`:
przyjmujemy wyłącznie kandydata o zgodnym tytule (lub tytule oryginalnym). Gdy znamy
rok, kandydat musi mieć datę różną o najwyżej 1 rok; dokładny rok wygrywa z sąsiednim,
a przy równych latach decyduje liczba głosów. Nieznany imiennik nie wygrywa z filmem
powszechnie znanym („Coco”: 0 i 21 tys. głosów). Przy kilku kandydatach bez roku nie zgadujemy.
"""

from __future__ import annotations

import re

from .data_store import normalize_title

ROK_W_TYTULE = re.compile(r"\(((?:19|20)\d{2})\)\s*$")


def _rok_z_wartosci(wartosc: object) -> str | None:
    tekst = str(wartosc or "").strip()
    return tekst[:4] if len(tekst) >= 4 and tekst[:4].isdigit() else None


def rok_z_tytulu(tytul: object) -> str | None:
    """Rok dopisany w tytule przez użytkownika: „Maniac (2018)” → „2018”."""
    dopasowanie = ROK_W_TYTULE.search(str(tytul or ""))
    return dopasowanie.group(1) if dopasowanie else None


def _tytuly(wynik: dict) -> set[str]:
    nazwy = {
        normalize_title(wynik.get(pole))
        for pole in ("name", "title", "original_name", "original_title")
    }
    return {n for n in nazwy if n}


def rok_wyniku(wynik: dict) -> str | None:
    return _rok_z_wartosci(wynik.get("first_air_date") or wynik.get("release_date"))


def _bez_nieznanych_imiennikow(zgodne: list[dict]) -> list[dict]:
    """Gdy wśród kandydatów jest film powszechnie znany, pomija pozycje prawie bez głosów."""
    glosy = [int(w.get("vote_count") or 0) for w in zgodne]
    if max(glosy) < 1000:
        return zgodne
    return [w for w, g in zip(zgodne, glosy) if g >= 10]


def wybierz_zgodny(wyniki: list[dict] | None, tytul: object, rok: object = "",
                   tytul_oryginalny: object = None) -> dict | None:
    """Zwraca kandydata zgodnego z tytułem i rokiem albo None (lepiej nic niż cudze dane)."""
    cele = {normalize_title(tytul), normalize_title(tytul_oryginalny)}
    cele.discard("")
    if not cele or not wyniki:
        return None

    rok_celu = _rok_z_wartosci(rok) or rok_z_tytulu(tytul)
    zgodne: list[dict] = []
    for wynik in wyniki:
        if not isinstance(wynik, dict) or not (_tytuly(wynik) & cele):
            continue
        rokW = rok_wyniku(wynik)
        if rok_celu and (not rokW or abs(int(rokW) - int(rok_celu)) > 1):
            continue
        zgodne.append(wynik)

    if not zgodne:
        return None
    if len(zgodne) > 1 and not rok_celu:
        return None  # dwie wersje o tym samym tytule i brak roku — nie zgadujemy
    return min(_bez_nieznanych_imiennikow(zgodne),
               key=lambda w: (rok_wyniku(w) != rok_celu, -int(w.get("vote_count") or 0)))


def wybierz_osobe(wyniki: list[dict] | None, nazwisko: object) -> dict | None:
    """Pierwsza osoba o dokładnie tym nazwisku albo None.

    Osoby nie mają roku, więc imienników nie da się rozstrzygnąć tak jak wersji filmu. TMDb
    sortuje trafienia od najbardziej znanej osoby — bierzemy pierwszą zgodną z nazwiskiem
    (reguła 1:1 z `resolveTmdbPersonId` we froncie), a trafienie o innym nazwisku odrzucamy.
    """
    cel = normalize_title(nazwisko)
    if not cel:
        return None
    return next(
        (o for o in (wyniki or []) if isinstance(o, dict) and normalize_title(o.get("name")) == cel),
        None,
    )
