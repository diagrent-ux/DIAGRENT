# DIAGRENT — skrócona instrukcja administratora

> Wewnętrzna ściąga do codziennej obsługi panelu. Opisuje działanie systemu, nie zastępuje regulaminu, umowy ani porady prawnej.  
> Stan bieżącej konfiguracji: **28.12.2026**.

## 1. Standardowy przebieg wynajmu

1. Klient wybiera produkt, termin i godziny, podaje dane oraz miejsce odbioru. Może wybrać dodatki i wpisać kod rabatowy.
2. System sprawdza godziny pracy, minimalne wyprzedzenie, rezerwacje i blokady dostępności.
3. Zgłoszenie trafia do **Centrum obsługi**. Samo wysłanie formularza nie oznacza jeszcze potwierdzonego wynajmu ani zawarcia umowy.
4. Administrator sprawdza dostępność, cenę i dane klienta, a następnie **potwierdza albo odrzuca** zgłoszenie. Decyzja uruchamia odpowiedni e-mail.
5. Po potwierdzeniu można przygotować umowę i pakiet dokumentów, wydać sprzęt oraz odnotować płatność.
6. Przy zwrocie sprawdź stan i kompletność wyposażenia, uzupełnij protokół i rozlicz kaucję.

**Zmiana terminu:** dostępna dla potwierdzonego wynajmu. Nowa data jest ponownie sprawdzana pod kątem dostępności.

**Przedłużenie:** klient składa prośbę przez indywidualny link najpóźniej **2 godziny przed aktualnym terminem zwrotu**. Administrator sprawdza kalendarz i dopłatę, po czym zatwierdza albo odrzuca wniosek. Po zatwierdzeniu system aktualizuje termin i cenę oraz wysyła wiadomość. Jeżeli umowa już istnieje, wygeneruj jej nową wersję.

## 2. Zasady naliczania ceny

- Podstawą jest cena za dobę przypisana do produktu.
- Można ustawić osobne ceny dla poszczególnych dni tygodnia; puste pole oznacza cenę bazową.
- Dla nowych produktów domyślne rabaty wynoszą: **2. doba – 10%, 3. doba – 20%, 4. i kolejne – 30%**. Wartości można zmienić osobno dla każdego produktu. Pierwsza doba jest liczona bez rabatu.
- Ważny kupon zastępuje zwykły rabat za długość wynajmu — rabaty nie sumują się. Dodatki są doliczane jednorazowo do całego wynajmu i nie są objęte rabatem za kolejne doby ani kuponem.
- Doba jest liczona w okresach 24 godzin. Jeżeli granica wypada w dniu zamkniętym lub przed otwarciem, system uwzględnia najbliższą możliwą godzinę zwrotu i skonfigurowaną tolerancję.

**Aktualne ustawienia rozliczania:**
- minimalne wyprzedzenie rezerwacji online: **2 godziny**;
- tolerancja przed naliczeniem kolejnej doby: **30 minut**;
- strefa czasowa: **Polska (Europe/Warsaw)**.

## 3. Kalendarz i dostępność

W zakładce **Kalendarz i dostępność** są trzy podzakładki:

### Kalendarz
Podgląd wynajmów, zajętych terminów i dostępności sprzętu.

### Blokady
Wszystkie rodzaje niedostępności są zebrane w jednym miejscu:

- **Urlop DIAGRENT** — blokuje całą ofertę w podanym zakresie dat; daty „Od” i „Do” są włącznie. Można ustawić, z jakim wyprzedzeniem strona pokaże informację o urlopie.
- **Blokada produktu** — blokuje wskazany przedział dat i godzin dla konkretnego produktu.
- **Całodniowa niedostępność zasobu** — blokuje pełne dni dla wybranego produktu; obie daty są włączne. Blokada jest uwzględniana także przy zgłoszeniach online, przedłużeniach i ręcznym dodawaniu wynajmu.
- **Blokada godzinowa całego sprzętu** — blokuje wybrane godziny odbioru lub zwrotu we wszystkich produktach.

Przed zatwierdzeniem wynajmu lub przedłużenia zawsze sprawdź kalendarz. System wykonuje ponowną kontrolę dostępności przy zapisie.

### Godziny i zasady
Tutaj ustawia się tygodniowy harmonogram odbiorów i zwrotów, minimalne wyprzedzenie oraz tolerancję naliczania kolejnej doby. Zamknięcie dnia blokuje odbiory i zwroty w tym dniu.

**Aktualny harmonogram:**

| Dzień | Godziny |
|---|---|
| Poniedziałek | 17:30–22:00 |
| Wtorek–piątek | 16:00–22:00 |
| Sobota–niedziela | 08:00–22:30 |

Aktualne wyprzedzenie urlopowe: **3 dni** przed rozpoczęciem urlopu.

## 4. Oferta: produkty, usługi i kupony

**Produkty** — można ustawić nazwę, kategorię, cenę dobową, kaucję, ceny według dni tygodnia, rabaty za długość najmu, dodatki, numer seryjny, opis, zdjęcie, instrukcję PDF, widoczność i wyróżnienie na stronie.

**Kategorie** — są wspólne dla katalogu i formularzy produktów. Kategorii używanej przez produkt nie można usunąć, dopóki produkt jest do niej przypisany.

**Usługi** — można edytować nazwę, opis, informację o cenie, obszar działania i widoczność. Zapytania o usługi rozpatruje się osobno od wynajmów sprzętu.

**Kody rabatowe** — można określić kod, procent rabatu, produkt lub zakres produktów, limit użyć i datę ważności.

## 5. Ustawienia systemowe

- **Dane i lokalizacje:** dane wynajmującego, publiczny e-mail i telefon, NIP oraz punkty odbioru. Adres korespondencyjny może być publikowany na stronie i w dokumentach. Dokładne adresy punktów odbioru zapisane w lokalizacjach są przeznaczone do obsługi wynajmu — nie wpisuj tu adresu przechowywania sprzętu, jeśli nie ma być ujawniany.
- **E-mail:** edycja siedmiu podstawowych szablonów (otrzymanie zgłoszenia, potwierdzenie, odrzucenie, pakiet dokumentów, zakończenie, zmiana terminu, anulowanie), link do opinii na Facebooku i historia wysyłek.
- **Bezpieczeństwo:** zmiana hasła, MFA i kody awaryjne. Kody awaryjne są jednorazowe i wyświetlane tylko podczas generowania — przechowuj je poza panelem.
- **Kopie i retencja:** kopia danych JSON oraz osobna kopia zdjęć i załączników ZIP. Odtworzenie danych i plików to dwie oddzielne operacje. Archiwa mogą zawierać dane klientów — przechowuj je w bezpiecznym miejscu.
- **Prywatność / RODO:** wyszukaj dane klienta, zweryfikuj jego tożsamość, sprawdź podgląd powiązanych rekordów, a dopiero potem zarejestruj i wykonaj wniosek. Dokumenty i ewidencja, które muszą być zachowane, mogą podlegać anonimizacji zamiast usunięcia.

**Retencja skonfigurowana w systemie:** kwalifikujące się zamknięte zapytania są sprawdzane do usunięcia po 12 miesiącach; umowy i protokoły mają osobny harmonogram retencji 5-letniej. Lista w panelu nie obejmuje plików Storage ani archiwum umów/protokołów.

## 6. Dokumenty i rozliczenia

- Pakiet dokumentów obejmuje m.in. umowę, regulamin, protokół wydania i zwrotu, informacje dotyczące bezpiecznego użytkowania oraz formularze wymagane w danym przypadku.
- Instrukcję PDF można przypisać do konkretnego produktu.
- Aktualizacja istniejącej umowy lub protokołu tworzy **kolejną wersję w archiwum** — nie nadpisuje poprzedniej. Poczekaj na zakończenie komunikatu „Generowanie i archiwizacja…”.
- W **Centrum obsługi → Rozliczenie płatności** zapisuj metodę, otrzymaną kwotę, datę i typ klienta. Zapis rozliczenia tworzy lub aktualizuje powiązany wpis przychodu w ewidencji. Nie dodawaj drugi raz tego samego przychodu ręcznie.
- Kaucja jest zabezpieczeniem, a nie automatycznym przychodem. Po sprawdzeniu sprzętu umowa przewiduje jej zwrot albo przedstawienie rozliczenia potrącenia w ciągu 24 godzin.

## 7. Ewidencja i kontrola

W **Ewidencji** można dodawać przychody, koszty, zwroty i korekty, wskazać B2C/B2B, formę płatności, kwotę faktycznie otrzymaną oraz numer dokumentu. Dostępny jest eksport CSV i podgląd wskaźników kwartalnych oraz rocznych.

> **Uwaga:** limit działalności nierejestrowanej widoczny w panelu jest opisany jako limit na 2026 r. Przed używaniem go w kolejnym roku sprawdź aktualny próg i zaktualizuj wartość w panelu/kodzie. Wskaźniki panelu nie zastępują weryfikacji obowiązków podatkowych i ewidencyjnych.

## 8. Codzienna kontrola administratora

1. Sprawdź nowe zgłoszenia i prośby o przedłużenie.
2. Przed decyzją zweryfikuj kalendarz, godziny, blokady, cenę i kaucję.
3. Po potwierdzeniu upewnij się, że klient otrzymał właściwą wiadomość i dokumenty.
4. Przy wydaniu i zwrocie uzupełnij protokół oraz sprawdź kompletność sprzętu.
5. Zapisz płatność i sprawdź powiązany wpis w ewidencji.
6. Regularnie pobieraj **obie** kopie: JSON i ZIP.

---
To jest skrócona instrukcja obsługi panelu. W razie rozbieżności pierwszeństwo mają aktualne ustawienia zapisane w panelu, bieżące dane wynajmu oraz obowiązujące wersje umowy i regulaminu.
