# DECISIONS.md — CineLog

Rejestr decyzji: co wybrano, co odrzucono i dlaczego. Wpisy dopisuje się na końcu; starych się nie
przepisuje — zmiana decyzji to nowy wpis, który wskazuje poprzedni.

Decyzje sprzed założenia rejestru opisują wiadomości commitów (`git log`).

---

## 2026-10-09 — Jeden plik projektu dla agentów: `AGENTS.md`
- **Wybrano:** fakty i konwencje projektu w `AGENTS.md` w repo; procedury w skillu `cinelog-verify`.
- **Odrzucono:** trzymanie ich w globalnej pamięci agenta (`MEMORY.md`).
- **Dlaczego:** pamięć trafia do każdej sesji, także niezwiązanej z projektem, i była prawie pełna.
  `AGENTS.md` ładuje się tylko w tym repo i jest wersjonowany razem z kodem.
- **Źródło:** commit `d65ad27`.

## 2026-11-15 — Remake to osobna pozycja biblioteki
- **Wybrano:** o tożsamości pozycji decyduje `tmdb_id`; bez niego tytuł razem z rokiem (front: `taSamaPozycja`
  w `static/js/modules/state.js`, backend: `services/data_store.py`).
- **Odrzucono:** dopasowanie po samym znormalizowanym tytule (rok wycinany z tytułu).
- **Dlaczego:** *Dune* (1984) i *Dune* (2021) były scalane w jedną pozycję, a usunięcie jednej kasowało obie.
- **Źródło:** audyt 2026-11, decyzja użytkownika („remake to inny film”).

## 2026-11-15 — Uszkodzony plik biblioteki: odmowa zapisu
- **Wybrano:** serwer nie nadpisuje pustego lub uszkodzonego pliku biblioteki; odkłada kopię `*.corrupt`
  i odmawia zapisu. Naprawia to wyłącznie import pliku (`replace_corrupt=True`).
- **Odrzucono:** traktowanie nieczytelnego pliku jak pustej listy.
- **Dlaczego:** pierwszy zapis po błędzie odczytu zastępował całą bibliotekę jedną pozycją.
- **Źródło:** audyt 2026-11, decyzja użytkownika.

## 2026-11-15 — Usunięcia przenoszą się przez Dysk Google
- **Wybrano:** usunięcie w trybie klienta zostawia ślad (`cinelog_deleted`, do roku, do 5000 wpisów), który
  jedzie na Dysk i jest stosowany przy scalaniu. Import pliku i przywrócenie kopii cofają ślady pozycji,
  które zawierają, i zastępują plik na Dysku zamiast scalać.
- **Odrzucono:** scalanie przez sumę zbiorów (usunięta pozycja wracała z drugiego urządzenia).
- **Dlaczego:** bez śladu nie da się odróżnić „usunięte tutaj” od „dodane tam”.
- **Źródło:** audyt 2026-11, wstępna zgoda użytkownika („myślę że tak”).

## 2026-11-15 — Serwer zapisuje tylko bibliotekę serwera
- **Wybrano:** żądania zmieniające bibliotekę (`/api/movies`, `/api/shows`, `/api/import`) wychodzą tylko wtedy,
  gdy w pamięci karty jest baza trybu serwera Flask; pilnuje tego `apiFetch`. Tryb klienta i demo zapisują
  w przeglądarce, także gdy serwer działa obok.
- **Odrzucono:** decydowanie po samej dostępności backendu (`state.backendAvailable`).
- **Dlaczego:** w trybie klienta na localhost odpowiedź serwera (jego własna lista) zastępowała bibliotekę
  użytkownika — przy usunięciu filmu i przy „weryfikacji ukończenia” seriali.
- **Źródło:** regresje `e2e/tryb-klienta-zapisy.spec.js`, `e2e/tryby-i-karty.spec.js`.

## 2026-11-15 — Martwe kontrolki usunięte, README opisuje stan faktyczny
- **Wybrano:** usunięcie przycisków bez obsługi („Oznacz kolejny (+1)”, „Kopiuj” w asystencie, baner instalacji
  PWA, licznik „0 odc.”) i poprawienie opisów w README.
- **Odrzucono:** dopisywanie brakujących funkcji.
- **Dlaczego:** decyzja użytkownika — dokumentacja ma opisywać to, co działa.
- **Źródło:** audyt 2026-11.

## 2026-11-16 — Imiennicy w profilu twórcy: pierwsza osoba o dokładnie tym nazwisku
- **Wybrano:** `/api/actor/details` bierze pierwszą osobę z TMDb, której nazwisko zgadza się dokładnie
  (`wybierz_osobe` w `services/dopasowanie.py`) — ta sama reguła co `resolveTmdbPersonId` we froncie.
- **Odrzucono:** odmowę przy dwóch trafieniach o tym samym nazwisku (reguła filmów i seriali) oraz branie
  `results[0]` w ciemno.
- **Dlaczego:** osoby nie mają roku, którym dałoby się rozstrzygnąć imienników; odmowa dawała pusty profil
  dla każdego twórcy z imiennikiem (Chris Evans, John Williams), a `results[0]` bywa osobą o innym nazwisku.
- **Źródło:** próba na żywo na `/api/actor/details`, `tests/test_dopasowanie_wszedzie.py`.

## 2026-11-16 — Scalanie z Dyskiem paruje wpisy jeden do jednego, najpierw po uuid
- **Wybrano:** `mergeLibraries` łączy wpis lokalny z najwyżej jednym wpisem z Dysku: najpierw po `uuid`
  (także gdy rematch zmienił `tmdb_id`), potem po tożsamości pozycji wśród wpisów bez pary
  (`_scalListe` w `static/js/drive_sync.js`). Biblioteka scalona z samą sobą zostaje bez zmian.
- **Odrzucono:** parowanie „pierwszy pasujący po `tmdb_id`” oraz automatyczne sklejanie przy scalaniu
  dwóch wpisów tej samej pozycji w jednej bibliotece.
- **Dlaczego:** przy dwóch wpisach o tym samym `tmdb_id` (np. polski i oryginalny tytuł serialu) oba lokalne
  trafiały w ten sam wpis z Dysku — jeden znikał, drugi szedł na Dysk dwa razy z tym samym `uuid`.
  Duplikaty w bibliotece usuwa użytkownik; synchronizacja nie kasuje wpisów po cichu.
- **Źródło:** weryfikacja na żywo na prawdziwej bibliotece (zapis na Dysk zablokowany),
  `e2e/drive-bezpieczenstwo.spec.js` („scalanie paruje wpisy jeden do jednego”).

## 2026-11-16 — Scalanie z Dyskiem rozlicza zmiany względem stanu bazowego
- **Wybrano:** przeglądarka zapamiętuje wersję wpisu sprzed pierwszej zmiany od ostatniej synchronizacji
  (`gdrive_stan_bazowy` w localStorage, czyszczony po udanej wysyłce). Automatyczne scalenie bierze z tej
  przeglądarki tylko pola faktycznie tu zmienione (także wyczyszczone), a odcinki rozlicza osobno:
  odznaczone tutaj znikają, zaznaczone tutaj dochodzą. Wpis nietknięty tutaj bierze wersję z Dysku.
  Po scaleniu stanem bazowym staje się wersja z Dysku, więc nieudana wysyłka nie psuje następnego scalenia.
- **Odrzucono:** znacznik czasu zmiany przy każdym wpisie (zależny od zegarów urządzeń, zmienia format pliku
  na Dysku) oraz pełną kopię ostatnio zsynchronizowanej biblioteki (druga kopia 1,4 MB w localStorage).
- **Dlaczego:** scalanie było sumą obu stron — cofnięcie, które nie zdążyło się wysłać, wracało z Dysku,
  a stare wartości z tej przeglądarki cofały zmiany z drugiego urządzenia w niezwiązanych pozycjach.
- **Granice:** bez stanu bazowego (ręczne „Scal” dwóch różnych bibliotek, zmiany czekające sprzed tej wersji,
  brak miejsca w localStorage) scalanie zostaje sumą — wtedy nic z przeglądarki nie przegrywa z Dyskiem.
- **Źródło:** `e2e/drive-bezpieczenstwo.spec.js` („scalanie wie, kto co zmienił”), próba na prawdziwym Dysku
  (serce zdjęte przy nieudanej wysyłce, po scaleniu plik równy stanowi sprzed próby).

## 2026-12-22 — Naprawa biblioteki dokłada gatunek i czas trwania tylko na życzenie
- **Wybrano:** `scripts/napraw_biblioteke.py --plik … --dokladaj` dopisuje `genre` i `runtime` wpisom bez tych
  pól; serial z TMDb krótszy niż obejrzana historia jest odrzucany, a wpis zostaje bez `tmdb_id`.
  Czas oglądania seriali liczy się z odcinka (import TVTime podaje sekundy), potem z serialu, na końcu 45 min.
- **Odrzucono:** dokładanie pól domyślnie (zmienia kształt bazy serwera) i dopisywanie opisów (pobiera je
  arkusz szczegółów, a plik na Dysku urósłby bez korzyści dla statystyk).
- **Dlaczego:** 759 z 765 filmów nie miało gatunku i czasu, więc wykres gatunków był pusty, a czas szacunkowy;
  „The Border (2014)” z dwoma obejrzanymi sezonami dostawał jednoodcinkowy serial z 2013 roku.
- **Źródło:** `tests/test_napraw_biblioteke.py`, `e2e/statystyki-czas.spec.js`, próba na kopii biblioteki.

## 2026-12-22 — Interfejs według Material 3 Expressive z paletą liczoną z koloru użytkownika
- **Wybrano:** wszystkie role kolorów liczy `static/js/modules/palette.js` (schemat TonalSpot, specyfikacja 2025);
  kształty i ruch są tokenami w `style.css`; przyciski, chipy i nawigacja biorą wymiary z klas, nie ze stylów inline.
- **Wybrano:** biblioteka `@material/material-color-utilities` leży w repo jako mały moduł ESM
  (`npm run build:vendor`), bo testy ładują surowe moduły bez bundlera.
- **Odrzucono:** własne przeliczanie HSL (zmieniało tylko część ról i nie pilnowało kontrastu) oraz Material Web
  (wymagałby przepisania komponentów na web components).
- **Dlaczego:** kolor przewodni nie zmieniał powierzchni, a kontrolki miały różne wysokości i ucięte etykiety.
- **Źródło:** `e2e/m3-expressive.spec.js`, m3.material.io.

## 2026-12-23 — Dopasowanie do TMDb: najpierw identyfikator, potem dokładny rok, na końcu głosy
- **Wybrano:** ta sama reguła w `services/dopasowanie.py`, `wybierzTrafienieWTmdb` i `scripts/napraw_biblioteke.py`:
  dokładny rok wygrywa z sąsiednim, przy równych latach decyduje liczba głosów, a kandydat bez daty odpada, gdy
  wpis ma rok. Przy filmie z co najmniej 1000 głosów pomijani są imiennicy, którzy mają ich mniej niż 10.
- **Wybrano:** skrypt naprawy ustala seriale po `show_id` (identyfikator TVDB z eksportu TVTime), pyta TMDb także
  po angielsku i przyjmuje ręczne wskazania `--wskaz UUID=TMDB_ID`.
- **Odrzucono:** pierwszy zgodny wynik z listy TMDb oraz rozpoznawanie serialu po liczbie obejrzanych odcinków
  (TVDB i TMDb inaczej dzielą sezony).
- **Dlaczego:** „Stowaway” (2021) dostawał film z 2022 r., „Wróg” (2014) pustą zaślepkę zamiast „Enemy”, a „Marco
  Polo” z 2014 r. serial z 1982. Sam dokładny rok też nie wystarcza: „Coco” Pixara przegrywało z nieznanym imiennikiem.
- **Zastępuje:** wpis z 2026-12-22 w części o serialach krótszych niż historia — odrzucenie działa tylko bez `show_id`.
- **Źródło:** `tests/test_dopasowanie_zrodel.py`, `tests/test_napraw_biblioteke.py`, `e2e/tmdb-dopasowanie.spec.js`,
  naprawa kopii biblioteki (969 pozycji).

## 2026-12-23 — ESLint w bramce, tylko z regułami na błędy wykonania
- **Wybrano:** `npm run check:js` (ESLint: `no-undef`, `no-const-assign`, `no-dupe-keys`, `no-unreachable`)
  w `npm run verify` i w CI. Nowe zależności deweloperskie: `eslint`, `globals`.
- **Odrzucono:** rozbudowę `scripts/check_frontend.py` o własne śledzenie zakresów zmiennych oraz zestaw
  `eslint:recommended` (zgłasza styl, a nie awarie).
- **Dlaczego:** `movies.js` używał `localOmdbKey`, którego nie zdefiniowano. Build i składnia przechodziły, a karta
  filmu bez odpowiedzi TMDb zostawała na „Wczytywanie szczegółów filmu...”. Wcześniej tak samo padł brak importu w `ui.js`.
- **Źródło:** `e2e/karty-i-puste-stany.spec.js`.

## 2026-12-23 — Ekspresja M3: duża liczba, kształty i falisty postęp w czystym CSS
- **Wybrano:** nagłówek biblioteki z liczbą w stylu display zamiast pigułki z licznikiem, kształty jako `clip-path: polygon()`
  o równej liczbie wierzchołków (tokeny `--md-shape-*`), falisty postęp jako maska SVG, rola `tertiary` dla rzeczy ukończonych.
- **Odrzucono:** `@material/web` (nowa zależność dla kilku elementów) oraz fale i kształty rysowane w JS.
- **Dlaczego:** kolory i kształty mieściły się w M3, ale wszystkie elementy miały podobną wagę i brakowało wyraźnego punktu skupienia.
- **Źródło:** `e2e/m3-ekspresja.spec.js`.

## 2026-12-23 — „Oglądaj dalej” liczy następny odcinek z danych o emisji, poza biblioteką
- **Wybrano:** pierwszy odcinek po najdalszym obejrzanym, tylko już wyemitowany (`last_episode_to_air` z TMDb), z pamięcią
  podręczną na dobę w osobnym kluczu `localStorage`. Przy numeracji niezgodnej z TMDb serial jest pomijany.
- **Odrzucono:** liczenie z samej biblioteki (4 z 204 seriali miały zapisane długości sezonów) oraz dopisywanie danych o emisji
  do biblioteki (samo wejście w „Seriale” wywoływałoby zapis na Dysk).
- **Dlaczego:** na bibliotece użytkownika reguła dała następny odcinek dla 60 z 69 seriali w trakcie, 9 było na bieżąco.
- **Źródło:** `e2e/ogladaj-dalej.spec.js`.

## 2026-12-29 — Filmy w „Premierach” także spoza biblioteki, jako osobne sekcje
- **Wybrano:** sekcje „Wkrótce w kinach” (TMDb `discover` dla kraju użytkownika, 60 dni, najwyżej 12) i „Kontynuacje filmów,
  które znasz” (serie TMDb obejrzanych filmów, bez serii ocenionych średnio poniżej 3). Wyniki są w osobnym kluczu
  `localStorage`, a do biblioteki film trafia dopiero po „+”. Eksport `.ics` obejmuje tylko bibliotekę.
- **Odrzucono:** ukrywanie albo limitowanie seriali oraz dopisywanie nowych dat premier do biblioteki
  (samo wejście w zakładkę wywoływałoby zapis na Dysk).
- **Dlaczego:** na liście „Do obejrzenia” użytkownika przed premierą były 2 filmy, a premier seriali 24.
- **Źródło:** `e2e/premiery-filmowe.spec.js`.

## 2026-12-29 — Premiery VOD: data krajowa albo wspólna data serwisu, plus nowości z abonamentów
- **Wybrano:** „Wkrótce na VOD” bierze cyfrową datę z kraju użytkownika, a bez niej datę, którą ten sam światowy serwis podał
  w co najmniej 3 krajach (karta ma dopisek „data światowa”). „Nowe na Twoich platformach” to filmy z ostatnich 45 dni
  dostępne w zaznaczonych abonamentach.
- **Odrzucono:** same daty krajowe (4 filmy na 90 dni) oraz daty amerykańskie bez warunku (w Polsce film bywa wtedy w kinie,
  np. „Tabloid”: za granicą Netflix, u nas dystrybucja kinowa).
- **Dlaczego:** TMDb prawie nie ma przyszłych polskich dat cyfrowych, ale dostępność w polskich abonamentach ma dobrą.
- **Źródło:** `e2e/premiery-vod.spec.js`.

## 2026-12-29 — Seriale spoza biblioteki w „Premierach”: debiuty i nowości z platform użytkownika
- **Wybrano:** „Seriale wkrótce na VOD” (debiuty w 60 dni, wyłącznie seriale, których wszystkie stacje w TMDb to platformy
  użytkownika) i „Nowe seriale na Twoich platformach” (debiuty z 45 dni dostępne w abonamentach). Obejrzane seriale z datą
  nowego odcinka dochodzą do premier z biblioteki.
- **Odrzucono:** nowe sezony seriali, których użytkownik nie zna (zakładkę zajęłyby wieloletnie serie w rodzaju „Chirurgów”),
  oraz reality, talk-show, wiadomości i telenowele. Osobnej sekcji powrotów nie ma: z 89 obejrzanych seriali 87 jest zakończonych.
- **Dlaczego:** TMDb nie podaje dat seriali dla krajów, ale serwisy światowe wydają je wszędzie tego samego dnia.
- **Źródło:** `e2e/premiery-seriali.spec.js`.

## 2026-12-30 — „Premiery” bez własnego filtra: rodzaj wybiera przełącznik Filmy/Seriale w nawigacji
- **Wybrano:** zakładka pokazuje filmy w trybie „Filmy”, a seriale w trybie „Seriale”. Zmiana trybu przy otwartych premierach
  zostawia w tej zakładce.
- **Odrzucono:** filtr Wszystkie/Seriale/Filmy w nagłówku zakładki (dublował nawigację i pozwalał oglądać seriale w trybie „Filmy”).
- **Dlaczego:** zgłoszenie użytkownika. Eksport `.ics` nadal obejmuje filmy i seriale z biblioteki.
- **Źródło:** `e2e/premiery-filmowe.spec.js`.

## 2027-01-01 — Jedna zakładka wspólna dla filmów i seriali
- **Wybrano:** zmiana Filmy/Seriale zostawia w tej samej zakładce („Obejrzane” odpowiada „Oglądanym”), a nowy widok zaczyna się
  od góry. Stan to jedno pole `state.activeTab`. Rozszerza regułę z wpisu o „Premierach” na wszystkie zakładki.
- **Odrzucono:** osobną zakładkę pamiętaną dla każdego rodzaju (przełączenie przenosiło np. z „Listy” do „Premier”).
- **Dlaczego:** zgłoszenie użytkownika; dolny pasek ma te same pozycje w obu rodzajach.
- **Źródło:** `e2e/przelaczanie-widokow.spec.js`.
