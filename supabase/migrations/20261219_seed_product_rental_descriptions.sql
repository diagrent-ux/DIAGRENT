-- DIAGRENT: uzupełnienie opisów zastosowania dla produktów widocznych w katalogu.
-- Opisy są niezależne od opisu technicznego i można je później zmieniać w panelu admina.

update public.products
set rental_description = 'Kupujesz mieszkanie, planujesz remont albo podejrzewasz, że przez okna lub ściany ucieka ciepło? Kamera termowizyjna HIKMICRO B20S pozwala sprawdzić rozkład temperatur na powierzchniach i szybciej znaleźć miejsca wymagające uwagi. Przyda się do wstępnej oceny mostków termicznych, nieszczelności, nierównomiernego ogrzewania oraz podejrzanych miejsc zawilgocenia. Wynajmij ją, jeśli chcesz lepiej ocenić stan mieszkania lub domu przed remontem albo po wykonanych pracach.'
where name ilike '%HIKMICRO B20S%';

update public.products
set rental_description = 'Po zalaniu, awarii instalacji lub remoncie trzeba szybko osuszyć pomieszczenie? Osuszacz Climative DHP 90 PRO pomaga ograniczyć nadmiar wilgoci w powietrzu i przyspieszyć schnięcie ścian, tynków oraz innych powierzchni. Sprawdzi się przy osuszaniu pomieszczeń po zalaniu, podczas prac remontowo-budowlanych i przy usuwaniu skutków podwyższonej wilgotności. Wynajmij urządzenie, gdy zwykłe wietrzenie nie wystarcza i chcesz sprawniej przywrócić pomieszczenie do użytkowania.'
where name ilike '%Climative DHP 90 PRO%';

-- Kontrola: sprawdź, czy oba produkty zostały odnalezione i mają przypisane opisy.
select name, rental_description
from public.products
where name ilike '%HIKMICRO B20S%'
   or name ilike '%Climative DHP 90 PRO%';
