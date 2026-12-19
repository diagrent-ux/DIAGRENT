# DIAGRENT — audyt formalno-prawny

Stan na: 19.12.2026 — aktualizacja po odpowiedziach użytkownika  
Zakres: strona diagrent.pl, wynajem sprzętu, formularze i działalność nierejestrowana.  
To wewnętrzna lista kontrolna, nie opinia prawna ani podatkowa.

## Status

| Obszar | Status | Ustalenie / dalsze działanie |
|---|---|---|
| Regulamin wynajmu | Projekt dodany — niepublikować jako ostateczny | `regulamin-wynajmu.html`; wymaga uzupełnienia danych wynajmującego, metod płatności, zasad anulowania i ewentualnych opłat, a następnie kontroli prawnej. |
| Umowa najmu | Generator istnieje, treść robocza | `assets/js/admin-documents.js`; generator nadal oznacza umowę jako projekt. Dopracować warunki szczegółowe i zgodność z regulaminem. |
| Protokół wydania/zwrotu | Generator istnieje | Dodać/zweryfikować pola na zdjęcia, stan licznika/akcesoria, uwagi i potwierdzenie rozliczenia kaucji. |
| Formularz odstąpienia | Generator istnieje | Zachować informację, że prawo odstąpienia zależy od sposobu zawarcia umowy; przekazywać formularz i pouczenie przed umową na odległość. |
| Reklamacje | Generator istnieje | Uzupełnić procedurę, kanały kontaktu i właściwe terminy ustawowe. |
| Polityka prywatności | Zaktualizowana do 1.2 | Dodano opis wdrożonej retencji 12 miesięcy / 5 lat i zastrzeżenie dotyczące kopii wiadomości e-mail. Zweryfikować faktyczne ustawienia dostawców i retencję poczty. |
| Polityka cookies | Zaktualizowana do 1.2 | Wyjaśniono pseudonimizowany charakter analityki. |
| Baner zgód | Zaktualizowany tekst | Tekst banera i ustawień mówi o pseudonimizowanej analityce, nie o anonimowej. Wykonać test w przeglądarce: odmowa, zgoda, wycofanie zgody i brak zdarzeń przed zgodą. |
| Retencja Supabase | Wdrożona i przetestowana integracyjnie | Test izolowany DB + Storage zakończony powodzeniem; nie oznacza to jeszcze wykonania live cleanup na danych klientów. |
| Działalność nierejestrowana | Warunek 60 miesięcy potwierdzony przez użytkownika | Użytkownik deklaruje, że nie wykonywał działalności gospodarczej w ostatnich 60 miesiącach. Nadal monitorować kwartalny limit przychodu należnego: 10 813,50 zł w 2026 r. |
| PIT | Do wdrożenia operacyjnego | Ewidencja przychodów i kosztów; rozliczenie w PIT-36. |
| VAT | Do oceny według skali i rodzaju czynności | Zwolnienie podmiotowe co do zasady do 240 000 zł sprzedaży w 2026 r., z wyjątkami ustawowymi. |
| Kasa fiskalna | Wymaga kontroli przed pierwszą transakcją i monitorowania limitu | Użytkownik przyjmuje gotówkę i BLIK. Dla B2C podstawowe zwolnienie podmiotowe wynosi 20 000 zł obrotu rocznie (proporcjonalnie przy rozpoczęciu w trakcie roku); przy przekroczeniu może powstać obowiązek kasy. Zwolnienie dla płatności bezgotówkowych wymaga zapłaty w całości za pośrednictwem banku/poczty/SKOK i ewidencji pozwalającej jednoznacznie przypisać płatność do transakcji. Gotówka nie spełnia tego warunku. BLIK trzeba kwalifikować według konkretnego kanału rozliczenia; nie zakładać, że każdy BLIK jest przelewem bankowym. Zweryfikować także, czy konkretne PKWiU/czynność nie jest wyłączona ze zwolnienia. |
| Faktury / KSeF | Do potwierdzenia przed pierwszą sprzedażą B2B | Sprawdzić obowiązek NIP, wystawiania faktur i harmonogram KSeF w zależności od statusu i wartości sprzedaży. |
| Obowiązki informacyjne B2C/B2B | Częściowo | Użytkownik doprecyzował, że klienci nie będą przyjmowani w mieszkaniu. Mieszkanie pozostaje prywatne i nie będzie miejscem wydawania sprzętu ani obsługi klientów. Sprzęt będzie wydawany/odbierany w komórce lokatorskiej oraz u klienta. Komórka jest zatem nie tylko magazynem, ale planowanym punktem osobistego wydawania sprzętu; jeżeli będzie używana regularnie i stale do obsługi klientów, istnieje istotne ryzyko uznania jej za lokal przedsiębiorstwa (część nieruchomości). Samo nazwanie jej komórką lokatorską nie rozstrzyga kwalifikacji. Umowy u klienta co do zasady są zawierane poza lokalem przedsiębiorstwa. Do czasu oceny statusu komórki należy stosować wobec umów podpisywanych tam standard informacji i dokumentów właściwy dla umów poza lokalem, ostrożnościowo. Przed podpisaniem trzeba przekazać dane identyfikacyjne wynajmującego, cenę, kaucję, zasady odpowiedzialności i reklamacji. |
| Ubezpieczenie | Niezweryfikowane | Sprawdzić OWU: najem osobom trzecim, kradzież, szkody w transporcie, pozostawienie sprzętu u klienta, działalność nierejestrowana. |
| BK2% / nieruchomość / garaż | Niezweryfikowane | Wymaga analizy konkretnej umowy kredytowej, dokumentów BGK (jeśli dotyczy) i zasad ubezpieczenia nieruchomości. |

## Odpowiedzi użytkownika i ich wpływ na audyt

- Działalność gospodarcza w ostatnich 60 miesiącach: **nie** (deklaracja użytkownika; warunek uznajemy za spełniony na potrzeby audytu).
- Płatności: **gotówka i BLIK**. Nie można stosować zwolnienia opartego na pełnej płatności przez bank do transakcji gotówkowych. Dla BLIK trzeba zachować dowód i sprawdzić, czy płatność trafia na rachunek bankowy oraz czy można ją jednoznacznie powiązać z konkretną umową.
- Zawarcie umowy: **osobiście**. To nie przesądza jeszcze, że umowa jest zawarta w lokalu przedsiębiorstwa; podpisanie poza takim lokalem może uruchomić przepisy o umowach zawieranych poza lokalem.
- Ubezpieczenie: **nieustalone**. Przed pierwszym wydaniem sprzętu sprawdzić OWU i uzyskać potwierdzenie, że polisa obejmuje komercyjny najem osobom trzecim.

## Zasady działalności nierejestrowanej — stan prawny 2026

- Limit od 1.01.2026 r. jest kwartalny i wynosi 225% minimalnego wynagrodzenia. Przy minimalnym wynagrodzeniu 4 806 zł daje to 10 813,50 zł przychodu należnego na kwartał.
- Warunek: w ostatnich 60 miesiącach osoba nie wykonywała działalności gospodarczej (z uwzględnieniem zasad dotyczących zawieszenia).
- Przekroczenie limitu powoduje uznanie działalności za gospodarczą od dnia przekroczenia i obowiązek złożenia wniosku do CEIDG w terminie 7 dni.
- Dla limitu liczy się przychód należny; dla PIT — co do zasady kwoty faktycznie otrzymane. To dwa różne sposoby liczenia.
- Dochód wykazuje się w PIT-36; można odliczyć udokumentowane koszty związane z uzyskaniem przychodu.
- Zwolnienie z VAT i zwolnienie z kasy fiskalnej to odrębne kwestie. Nie należy utożsamiać limitu działalności nierejestrowanej z limitami VAT lub kasy.

## Dane i decyzje potrzebne do zamknięcia audytu

1. Ustalić dokładne miejsce podpisywania umowy: lokal przedsiębiorstwa czy miejsce poza nim (np. miejsce wydania sprzętu / garaż / lokal klienta).
2. Ustalić, czy BLIK będzie przyjmowany jako przelew na rachunek, czy przez terminal/operatora; określić sposób ewidencji płatności i kaucji.
3. Ustalić zasady anulowania po zawarciu umowy oraz ewentualne opłaty za opóźnienie — konkretne kwoty i sposób obliczania.
4. Uzupełnić dane wynajmującego do umów i informacji przedumownych; adres korespondencyjny nie musi być eksponowany jako adres odbioru, ale klient musi otrzymać wymagane prawem dane.
5. Zweryfikować zakres i warunki ubezpieczenia sprzętu oraz nieruchomości — status polisy pozostaje nieznany.
6. Sprawdzić dokumenty kredytu BK2% i ewentualne warunki gwarancji BGK, jeśli występuje.
7. Ustalić prognozowany obrót B2C i sposób dokumentowania każdej transakcji dla kontroli limitu kasy fiskalnej.

## Źródła urzędowe do dalszej weryfikacji

- Biznes.gov.pl — działalność nierejestrowana: https://biznes.gov.pl/pl/portal/00115
- Podatki.gov.pl — działalność nierejestrowana: https://podatki.gov.pl/poradniki-i-informatory/dzialalnosc-nierejestrowana
- Podatki.gov.pl — PIT z działalności nierejestrowanej: https://podatki.gov.pl/podatki-osobiste/pit/informacje-podstawowe/co-jest-opodatkowane/dochody-z-dzialalnosci-nierejestrowanej
- UOKiK — terminy odstąpienia: https://prawakonsumenta.uokik.gov.pl/prawo-odstapienia-od-umowy/terminy-odstapienie/
- Ustawa o prawach konsumenta: https://eli.gov.pl/eli/DU/2024/1796/ogl
- Prawo komunikacji elektronicznej, art. 399: https://eli.gov.pl/eli/DU/2024/1221/ogl

## Kryterium zamknięcia audytu

Audyt można zamknąć dopiero po: (a) uzupełnieniu i zatwierdzeniu regulaminu oraz wzorów umów, (b) sprawdzeniu rzeczywistego mechanizmu zgód i informacji RODO, (c) potwierdzeniu rozliczeń, VAT i kasy fiskalnej dla przyjętych metod płatności, (d) weryfikacji polisy i warunków kredytu, (e) usunięciu wszystkich tymczasowych oznaczeń „projekt / do weryfikacji” z dokumentów przeznaczonych do użycia.


## Dodatkowe ustalenia — kasa fiskalna i BLIK

- Ogólne zwolnienie podmiotowe z kasy fiskalnej wynosi 20 000 zł wartości sprzedaży na rzecz konsumentów i rolników ryczałtowych w roku podatkowym; przy rozpoczęciu sprzedaży w trakcie roku limit jest proporcjonalny. Działalność nierejestrowana sama w sobie nie zwalnia z kasy.
- Zwolnienie dla określonych usług opłaconych bezgotówkowo wymaga spełnienia warunków rozporządzenia, w tym pełnej zapłaty za pośrednictwem banku/poczty/SKOK oraz jednoznacznej identyfikacji transakcji w ewidencji i dowodach zapłaty. Nie obejmuje płatności gotówką.
- Płatności BLIK mogą być realizowane różnymi kanałami. Przed zastosowaniem zwolnienia należy ustalić, czy konkretny sposób płatności spełnia warunek przekazania całej kwoty za pośrednictwem banku na rachunek podatnika. Sam napis „BLIK” na potwierdzeniu nie wystarcza do automatycznego przyjęcia zwolnienia.
- Do potwierdzenia pozostaje planowany roczny obrót B2C i to, czy DIAGRENT ma przyjmować BLIK wyłącznie na rachunek bankowy, czy również przez terminal/operatora płatności.


## Miejsce zawierania umów — aktualizacja

Użytkownik potwierdził, że klienci nie będą przyjmowani w mieszkaniu; mieszkanie pozostaje prywatne i nie będzie punktem wydawania sprzętu. Wydawanie/odbiór sprzętu i osobista obsługa będą odbywać się w komórce lokatorskiej oraz u klienta. Komórka będzie więc wykorzystywana do regularnej obsługi klientów, a nie wyłącznie do magazynowania. Na gruncie art. 2 pkt 3 ustawy o prawach konsumenta może to przemawiać za uznaniem komórki za lokal przedsiębiorstwa jako części nieruchomości, jeżeli faktycznie będzie tam prowadzona działalność na stałe. Kwalifikacja wymaga sprawdzenia charakteru komórki, zasad korzystania z nieruchomości i rzeczywistej częstotliwości obsługi. Umowa podpisywana u klienta co do zasady jest umową poza lokalem przedsiębiorstwa. Przy umowach poza lokalem konsumentowi co do zasady przysługuje 14 dni na odstąpienie; w określonych przypadkach nieumówionej wizyty przedsiębiorcy w domu konsumenta termin wynosi 30 dni. Przed zawarciem takiej umowy należy przekazać wymagane informacje i wzór formularza odstąpienia na papierze lub innym trwałym nośniku. Źródła: ustawa o prawach konsumenta, art. 2, 12, 15, 27–29; UOKiK — sprzedaż poza lokalem.


## Aktualizacja — miejsce wydawania sprzętu (19.12.2026)

- Mieszkanie: wyłącznie prywatne; bez przyjmowania klientów, podpisywania umów i wydawania sprzętu.
- Komórka lokatorska: planowany punkt wydawania i odbioru sprzętu oraz osobistej obsługi klientów. To istotnie zmienia ocenę względem samego magazynowania. Regularna obsługa klientów może oznaczać stałe prowadzenie działalności w części nieruchomości, a więc lokal przedsiębiorstwa w rozumieniu art. 2 pkt 3 lit. a ustawy o prawach konsumenta. Nie przesądzamy tego bez ustalenia statusu komórki i zasad korzystania z nieruchomości.
- U klienta: umowa zawierana przy fizycznej obecności stron co do zasady jest umową poza lokalem przedsiębiorstwa; należy przekazywać wymagane informacje i formularz odstąpienia.
- Działanie ostrożnościowe: do czasu rozstrzygnięcia statusu komórki przekazywać klientom również przy podpisywaniu umów w komórce pełne informacje i dokumenty dla umów poza lokalem przedsiębiorstwa.
