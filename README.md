# USOSme — planer zajęć WNE UW

Lokalna aplikacja do układania planu, porównywania grup i sprawdzania ich dostępności w USOSweb WNE. Możesz wskazać grupę pierwszego wyboru i grupy zapasowe. Odczyt planu i podgląd grup nie zapisują na zajęcia.

## Uruchomienie

Wymagane są Node.js 24 oraz Microsoft Edge. W katalogu projektu uruchom:

```powershell
npm.cmd install
npm.cmd test
npm.cmd start
```

Otwórz adres podany w terminalu, domyślnie [http://127.0.0.1:4444/](http://127.0.0.1:4444/). Aby zmienić port w PowerShell:

```powershell
$env:PORT = 4445
npm.cmd start
```

Otwieraj aplikację przez ten adres. Sam plik `web/index.html` ani serwer statyczny nie obsłużą lokalnego API. Jeśli port jest zajęty, wybierz inny i otwórz nowy adres z terminala. Po ponownym uruchomieniu serwera odśwież stronę.

## Układanie planu

W karcie **Programy studiów** wybierz rocznik, stopień, program i semestr. Wyszukaj przedmiot, rozwiń go i dodaj grupę do planu. Możesz też dodać zajęcia ręcznie w karcie **Plan zajęć**. Podaj kod przedmiotu, typ zajęć, numery grup i godziny. Przycisk **Wyżej** zmienia kolejność grup zapasowych. Widok tygodnia pokazuje pierwsze wybory i kolizje; opcja **Pełna w symulacji** pozwala sprawdzić wybór zapasowy. Plan jest przechowywany lokalnie w przeglądarce.

Przy przedmiocie można pobrać publiczny plan zajęć WNE z godzinami grup. Przy chwilowym przeciążeniu USOSweb aplikacja ponawia ten odczyt maksymalnie dwa razy, z przerwami 2 i 5 sekund. Uwzględnia też nagłówek `Retry-After`, do 30 sekund. Ponawianie dotyczy tylko pobierania planu, nie operacji zapisu. Brak grup w wyniku może oznaczać, że WNE nie opublikował planu dla wybranego kodu i cyklu.

## Podgląd i zapis w USOSweb

**Sprawdź grupy w WNE** odczytuje dozwoloną stronę szczegółów rejestracji dla przedmiotu i cyklu. Podgląd nie wykonuje zapisu. Jeśli strona nie zawiera rozpoznawanej tabeli grup, wynik pozostaje nieustalony. Dane o godzinach z publicznego planu nie potwierdzają wolnych miejsc; dostępność sprawdź na stronie rejestracji.

Do zapisu podaj przy zajęciach adres ekranu wyboru grup w bezpośredniej rejestracji WNE. **Zapisz w USOSweb** wymaga potwierdzenia podsumowania konkretnego planu. Potwierdzenie jest jednorazowe i wygasa po dwóch minutach. Przy pierwszej próbie aplikacja otwiera Edge z osobnym profilem `.edge-profile`. Zaloguj się tam samodzielnie, a następnie ponów operację w planerze.

Adapter zapisu jest prototypem. Rozpoznaje tabelę z typem zajęć, kolumnami „Grupa”, „Zapisanych” i „Limit górny”, akcją zapisu w wierszu oraz statusem „TWOJA GRUPA”. Inny układ strony lub dodatkowe potwierdzenie wymagają dopasowania adaptera. Sprawdź wynik każdej operacji w USOSweb. Planer porównuje jeden tygodniowy przedział na grupę; zajęcia nieregularne i wieloterminowe zweryfikuj w USOSweb.

Lokalne API przyjmuje żądania `POST` tylko z uruchomionego planera pod `127.0.0.1`. Serwer przekazuje losowy klucz sesji w ciasteczku `HttpOnly` i `SameSite=Strict`, ważnym 12 godzin. Kod strony nie odczytuje klucza. Testy API korzystają z atrap i nie zapisują na zajęcia.

## Struktura

- `server.js` — serwer lokalny i API.
- `web/` — interfejs.
- `shared/` — reguły planowania.
- `backend/` — pobieranie harmonogramów i adapter Edge.
- `data/` — programy studiów, kody i zapisane harmonogramy.
- `tests/` — testy API i zachowania aplikacji.

## Zasady projektu

1. Umiarkowana ilość kodu: Node.js, natywny HTML, CSS i JavaScript oraz Playwright dla Edge.
2. Jawne reguły: wynik pokazuje kolejność prób i powody pominięcia grup.
3. Małe, sprawdzalne zachowanie: testy obejmują API `POST`, grupy zapasowe i kolizje.
4. Weryfikacja skutków: przy niejednoznacznym wyniku zapisu adapter zatrzymuje przebieg.
