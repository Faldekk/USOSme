# Planer rejestracji WNE UW

Wymaga Node.js 24 i zainstalowanego Microsoft Edge.

```powershell
npm.cmd install
npm.cmd test
npm.cmd start
```

Uruchom npm.cmd start i otwórz zwykły adres wyświetlony w terminalu (domyślnie http://127.0.0.1:4444/). Serwer tworzy losowy klucz sesji i przekazuje go wyłącznie jako ciasteczko HttpOnly; SameSite=Strict. JavaScript strony nie może go odczytać. Ciasteczko wygasa po 12 godzinach. Po restarcie serwera odśwież stronę, aby rozpocząć nową sesję. Zapis wymaga potwierdzenia podsumowania konkretnego planu. Potwierdzenie jest jednorazowe i wygasa po dwóch minutach. Dodaj przedmioty, numery grup i godziny. Kolejność grup możesz zmieniać przyciskiem „Wyżej”. Widok tygodnia pokazuje pierwsze wybory i zaznacza kolizje. Pola „Pełna w symulacji” pozwalają sprawdzić wybór zapasowy. Plan jest zapisywany w pamięci lokalnej przeglądarki.

## Programy i harmonogramy

Wybierz rocznik, stopień, kierunek i semestr w karcie Programy studiów. Rozwiń przedmiot, aby zobaczyć zapisane grupy lub pobrać publiczny plan z WNE. Cykl roczny obejmuje oba semestry. Grupy bez opublikowanej godziny mają odsyłacz do wykazu WNE. Dodanie grupy do planu działa lokalnie.

## Struktura projektu

- `server.js` uruchamia lokalny serwer i obsługuje API.
- `web/` zawiera interfejs, a `shared/` reguły planowania.
- `backend/` odpowiada za odczyt harmonogramów i adapter Edge.
- `data/` zawiera kody, harmonogramy i programy studiów z PDF-ami.
- `tests/` zawiera testy API i przeglądarki.

## Połączenie z WNE

Podgląd obsługuje kartę „Szczegóły rejestracji” danego przedmiotu i cyklu w WNE. Pobiera wyłącznie dokument tej karty, bez przekierowań, skryptów i dodatkowych żądań. Jeśli karta nie zawiera tabeli grup, wynik pozostaje nieustalony.

W każdej pozycji wklej adres ekranu wyboru grup dla danego przedmiotu w bezpośredniej rejestracji WNE. Przy pierwszym uruchomieniu zapisu aplikacja otwiera okno Edge z osobnym lokalnym profilem. Zaloguj się tam samodzielnie i ponownie uruchom zapis w planerze. Profil Edge przechowuje sesję w katalogu .edge-profile.

Adapter jest prototypem. Obsługuje ekran z tabelą typu zajęć, kolumnami „Grupa”, „Zapisanych” i „Limit górny”, jednoznaczną akcją zapisu w wierszu, oraz statusem „TWOJA GRUPA”. Jeśli ekran używa formularza zbiorczego, dodatkowego potwierdzenia lub innych etykiet, adapter wymaga dopasowania na aktywnej turze. Testy API używają atrap i nie wykonują operacji na uczelni.

Planer porównuje jeden tygodniowy przedział na grupę, wpisany przez użytkownika. Przy wyborze zapasowym uwzględnia wcześniejsze wyniki oraz pierwsze wybory jeszcze nieprzetworzonych zajęć. Sprawdź wieloterminowe i nieregularne zajęcia w USOSweb.

## Cztery zasady zastosowane w projekcie

1. Umiarkowana ilość kodu. Node.js, natywny HTML, CSS i JavaScript oraz Playwright dla Edge.
2. Jawne reguły. Kolejność prób i powody pominięcia grupy są widoczne w wyniku.
3. Małe, sprawdzalne zachowanie. Testy obejmują API POST, wybór zapasowy, kolizje i przerwanie po wyniku niejednoznacznym.
4. Weryfikacja skutków. Adapter potwierdza zapis w konkretnym wierszu, a przy braku potwierdzenia zatrzymuje przebieg.
