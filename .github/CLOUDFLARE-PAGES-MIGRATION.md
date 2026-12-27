# DIAGRENT — konfiguracja produkcyjna po migracji do Cloudflare Pages

**Status:** migracja produkcyjna zakończona 27 grudnia 2026 r.  
**Adres główny:** https://diagrent.pl  
**Adres www:** https://www.diagrent.pl — przekierowanie 301 na `https://diagrent.pl`.

## 1. Hosting produkcyjny

Frontend i panel administratora są publikowane przez Cloudflare Pages w projekcie `diagrent`.

| Ustawienie | Wartość |
|---|---|
| Projekt | `diagrent` |
| Production branch | `main` |
| Framework preset | `None` |
| Root directory | katalog główny repozytorium |
| Build command | `bash scripts/build-cloudflare-pages.sh` |
| Build output directory | `dist` |
| Zmienne środowiskowe builda | nie są wymagane dla statycznego builda |

Skrypt builda publikuje wyłącznie zatwierdzone strony HTML, panel `admin/`, zasoby `assets/`, favicon, `robots.txt`, `sitemap.xml` oraz `_headers`. Nie publikuje katalogu `supabase/`, migracji SQL, workflowów GitHub ani materiałów audytowych.

## 2. Domena i DNS

- Strefa DNS domeny `diagrent.pl` jest obsługiwana przez Cloudflare.
- Domena główna `diagrent.pl` jest podpięta do projektu Pages jako Custom Domain.
- `www.diagrent.pl` jest podpięta do tego samego projektu i przekierowywana regułą 301 na domenę główną.
- Rekordy pocztowe OVH i rekordy weryfikacyjne Resend pozostają w strefie DNS. Nie usuwaj ani nie zmieniaj rekordów MX, SPF, DKIM, DMARC lub rekordów Resend przy pracach dotyczących strony.

## 3. GitHub i publikacja kodu

Repozytorium `diagrent-ux/DIAGRENT` pozostaje repozytorium kodu źródłowego i jest połączone z Cloudflare Pages przez Git integration. Push do gałęzi produkcyjnej `main` uruchamia build i wdrożenie Cloudflare Pages.

GitHub Pages nie jest już hostem strony produkcyjnej. Plik `CNAME` używany wcześniej przez GitHub Pages został usunięty z głównego katalogu repozytorium. Nie usuwaj repozytorium ani integracji Git z Cloudflare Pages — są wykorzystywane do utrzymania kodu i publikacji nowych wersji.

Workflowy GitHub Actions związane z walidacją kodu i wdrażaniem Supabase pozostają aktywne. Szczególnie `.github/workflows/deploy-supabase-functions.yml` jest częścią procesu wdrażania backendu.

## 4. Usługi backendowe — bez zmian przy migracji hostingu

- Supabase nadal obsługuje bazę danych, uwierzytelnianie panelu, Storage, Edge Functions i zadania harmonogramu.
- Resend nadal obsługuje transakcyjną wysyłkę wiadomości e-mail.
- Cloudflare Turnstile nadal chroni formularze przed spamem.

Nie przenoś tych usług do Cloudflare Pages i nie zmieniaj ich sekretów ani polityk dostępu tylko z powodu zmian hostingu statycznego frontendu.

## 5. Kontrola po wdrożeniu

Po każdej istotnej zmianie sprawdź:

- stronę główną, katalog, stronę produktu i wszystkie dokumenty prawne;
- logowanie do panelu administratora, kalendarz i centrum obsługi;
- pobieranie zdjęć i instrukcji oraz dodawanie nowych plików;
- wysłanie formularza wynajmu, zapis w Supabase i walidację kodu rabatowego;
- generowanie umowy i protokołu PDF;
- wysyłkę wiadomości e-mail z załącznikami;
- oba adresy domenowe oraz przekierowanie `www` → domena główna.

## 6. Przywracanie poprzedniej wersji

W razie problemu z frontendem skorzystaj z historii wdrożeń i funkcji rollback w panelu Cloudflare Pages. Zmiany w bazie, Storage i Edge Functions Supabase należy analizować i cofać oddzielnie — rollback frontendu nie cofa zmian backendu.
