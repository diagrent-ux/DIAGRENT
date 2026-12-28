# DIAGRENT

Publiczny serwis DIAGRENT — katalog sprzętu, zapytania o wynajem, panel administracyjny i obsługa dokumentów.

**Adres produkcyjny:** https://diagrent.pl  
**Adres alternatywny:** https://www.diagrent.pl (przekierowanie 301 na domenę główną)

## Hosting i publikacja

Frontend produkcyjny jest hostowany w **Cloudflare Pages**:

| Ustawienie | Wartość |
|---|---|
| Projekt Cloudflare Pages | `diagrent` |
| Domena główna | `diagrent.pl` |
| Domena `www` | `www.diagrent.pl` → przekierowanie 301 na `diagrent.pl` |
| Gałąź produkcyjna | `main` |
| Polecenie build | `bash scripts/build-cloudflare-pages.sh` |
| Katalog publikacji | `dist` |

Cloudflare Pages korzysta z integracji Git z repozytorium `diagrent-ux/DIAGRENT`. GitHub jest wykorzystywany do przechowywania kodu źródłowego, historii zmian i automatyzacji developerskich; **nie jest już hostingiem strony produkcyjnej**.

Pliki przeznaczone do publikacji są składane przez `scripts/build-cloudflare-pages.sh`. Katalog `dist/` zawiera wyłącznie publiczny frontend, panel administratora i wymagane zasoby. Źródła Supabase, migracje SQL, notatki audytowe i workflowy nie trafiają do publicznego katalogu.

## Architektura usług

- **Cloudflare Pages, DNS i proxy/CDN** — hosting frontendu, obsługa domeny i ruchu HTTP/HTTPS.
- **Cloudflare Turnstile** — ochrona formularzy przed automatycznym spamem.
- **Supabase** — baza danych, Auth, Storage, Edge Functions i zadania harmonogramu.
- **Resend** — transakcyjna wysyłka wiadomości e-mail i dokumentów.
- **GitHub** — repozytorium kodu źródłowego oraz automatyzacje CI/CD, w tym wdrażanie Edge Functions Supabase.

Zmiana hostingu frontendu nie wymaga przenoszenia ani przebudowy bazy Supabase, Storage, Edge Functions, harmonogramów ani konfiguracji Resend.

## Kontrole i automatyzacje

- `.github/workflows/cloudflare-pages-build-test.yml` — budowa i sprawdzenie artefaktu `dist`.
- `.github/workflows/deploy-supabase-functions.yml` — wdrażanie funkcji Supabase.
- Pozostałe workflowy walidują kod i testy związane z obsługą wynajmu, dokumentów oraz retencją.

Nie usuwaj integracji GitHub z Cloudflare Pages ani workflowów używanych do wdrażania Supabase bez uprzedniej zmiany procesu publikacji.

## Zasady biznesowe

- Wysłanie zapytania o wynajem nie jest rezerwacją i samo w sobie nie blokuje terminu.
- Potwierdzenie wynajmu następuje po sprawdzeniu dostępności przez administratora.
- Wydanie i zwrot sprzętu odbywają się osobiście w Grodzisku Wielkopolskim; dokładny adres jest przekazywany po uzgodnieniu wynajmu.
- Zapytania o usługi dodatkowe są rozpatrywane indywidualnie.

## Bezpieczeństwo

Nigdy nie umieszczaj w frontendzie ani w publicznym repozytorium kluczy Supabase service role, kluczy API Resend, sekretu Turnstile ani innych sekretów. Sekrety przechowuj w ustawieniach odpowiednich usług i w sekretach GitHub Actions tylko wtedy, gdy dany workflow ich wymaga.

## Dokumentacja administratora

Skrócona instrukcja obsługi panelu, zasad naliczania cen, kalendarza i blokad, ustawień systemowych, dokumentów oraz rozliczeń znajduje się w [docs/INSTRUKCJA-ADMINISTRATORA.md](docs/INSTRUKCJA-ADMINISTRATORA.md).
