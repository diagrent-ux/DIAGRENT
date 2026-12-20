-- Give every customer rental email one shared DIAGRENT layout.
-- The message-specific content and every existing business datum are retained.
alter table public.rental_email_templates
  drop constraint if exists rental_email_templates_code_check;

alter table public.rental_email_templates
  add constraint rental_email_templates_code_check
  check (code in ('received','confirmation','documents','completion','rejection','date_changed'));

insert into public.rental_email_templates (code,name,subject,html_body,updated_at)
values
(
 'received',
 'Otrzymanie zapytania',
 'Otrzymaliśmy Twoje zapytanie – DIAGRENT',
 $received$
<p style="margin:0 0 14px">Dzień dobry {{customer_name}},</p>
<p style="margin:0 0 18px">Otrzymaliśmy zapytanie o wynajem sprzętu <b>{{product_name}}</b>.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;background:#fff8f1;border:1px solid #f1dfcf">
<tr><td style="padding:15px 16px">
<p style="margin:0 0 8px;font-size:12px;font-weight:700;color:#8b6a51;text-transform:uppercase">Wybrany termin</p>
<p style="margin:0;font-size:15px;line-height:1.6"><b>Od:</b> {{start_date}}<br><b>Do:</b> {{end_date}}</p>
</td></tr></table>
<p style="margin:18px 0 0">To potwierdzenie otrzymania zapytania, a nie rezerwacji. Sprawdzimy dostępność sprzętu i skontaktujemy się z Tobą.</p>
$received$
),
(
 'confirmation',
 'Potwierdzenie wynajmu',
 'Potwierdzenie wynajmu – DIAGRENT',
 $confirmation$
<p style="margin:0 0 14px">Dzień dobry {{customer_name}},</p>
<p style="margin:0 0 18px">Potwierdzamy rezerwację sprzętu <b>{{product_name}}</b>.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;background:#fff8f1;border:1px solid #f1dfcf">
<tr><td style="padding:15px 16px">
<p style="margin:0 0 8px;font-size:12px;font-weight:700;color:#8b6a51;text-transform:uppercase">Szczegóły wynajmu</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;font-size:14px">
<tr><td style="padding:7px 0;color:#716b64;border-top:1px solid #eadfd4">Odbiór</td><td style="padding:7px 0;text-align:right;font-weight:700;border-top:1px solid #eadfd4">{{start_date}}</td></tr>
<tr><td style="padding:7px 0;color:#716b64;border-top:1px solid #eadfd4">Zwrot</td><td style="padding:7px 0;text-align:right;font-weight:700;border-top:1px solid #eadfd4">{{end_date}}</td></tr>
<tr><td style="padding:7px 0;color:#716b64;border-top:1px solid #eadfd4">Czynsz</td><td style="padding:7px 0;text-align:right;font-weight:700;border-top:1px solid #eadfd4">{{total_price}}</td></tr>
<tr><td style="padding:7px 0;color:#716b64;border-top:1px solid #eadfd4">Kaucja</td><td style="padding:7px 0;text-align:right;font-weight:700;border-top:1px solid #eadfd4">{{deposit}}</td></tr>
</table></td></tr></table>
<p style="margin:18px 0 0"><b>Adres odbioru:</b><br>{{pickup_place}}</p>
$confirmation$
),
(
 'documents',
 'Pakiet dokumentów',
 'Dokumenty dotyczące wynajmu – DIAGRENT',
 $documents$
<p style="margin:0 0 14px">Dzień dobry {{customer_name}},</p>
<p style="margin:0 0 16px">W załączeniu przesyłamy pięć dokumentów dotyczących wynajmu sprzętu <b>{{product_name}}</b>: regulamin wynajmu, zasady bezpiecznego użytkowania, pouczenie i formularz odstąpienia od umowy, formularz reklamacyjny oraz formularz zgłoszenia awarii lub uszkodzenia.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;background:#fff8f1;border:1px solid #f1dfcf">
<tr><td style="padding:15px 16px">
<p style="margin:0 0 8px;font-size:12px;font-weight:700;color:#8b6a51;text-transform:uppercase">Szczegóły wynajmu</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;font-size:14px">
<tr><td style="padding:7px 0;color:#716b64;border-top:1px solid #eadfd4">Termin od</td><td style="padding:7px 0;text-align:right;font-weight:700;border-top:1px solid #eadfd4">{{start_date}}</td></tr>
<tr><td style="padding:7px 0;color:#716b64;border-top:1px solid #eadfd4">Termin do</td><td style="padding:7px 0;text-align:right;font-weight:700;border-top:1px solid #eadfd4">{{end_date}}</td></tr>
<tr><td style="padding:7px 0;color:#716b64;border-top:1px solid #eadfd4">Czynsz</td><td style="padding:7px 0;text-align:right;font-weight:700;border-top:1px solid #eadfd4">{{total_price}}</td></tr>
<tr><td style="padding:7px 0;color:#716b64;border-top:1px solid #eadfd4">Kaucja</td><td style="padding:7px 0;text-align:right;font-weight:700;border-top:1px solid #eadfd4">{{deposit}}</td></tr>
</table></td></tr></table>
<p style="margin:18px 0 0"><b>Instrukcja obsługi:</b> jeżeli do produktu przypisano instrukcję producenta, została dołączona jako osobny plik PDF. W przeciwnym razie instrukcja i informacje dotyczące konkretnego egzemplarza zostaną przekazane najpóźniej przy wydaniu sprzętu.</p>
<p style="margin:14px 0 0"><b>Adres odbioru:</b><br>{{pickup_place}}</p>
<p style="margin:14px 0 0">Umowa najmu oraz protokół wydania i zwrotu zostaną przygotowane do podpisu przy wydaniu sprzętu. Prosimy o zapoznanie się z załączonymi dokumentami przed odbiorem.</p>
$documents$
),
(
 'completion',
 'Zakończenie wynajmu',
 'Dziękujemy za wynajem – DIAGRENT',
 $completion$
<p style="margin:0 0 14px">Dzień dobry {{customer_name}},</p>
<p style="margin:0 0 14px">Dziękujemy za wynajem sprzętu <b>{{product_name}}</b> i zaufanie do DIAGRENT. Mamy nadzieję, że wszystko przebiegło pomyślnie, a sprzęt dobrze się sprawdził.</p>
<!-- REVIEW_BLOCK_START -->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;background:#fff8f1;border:1px solid #f1dfcf">
<tr><td align="center" style="padding:18px 16px">
<div style="font-size:22px;letter-spacing:3px;color:#e8792d">★★★★★</div>
<p style="margin:8px 0;font-size:17px;font-weight:700">Podzielisz się opinią?</p>
<p style="margin:0 0 14px;font-size:14px;color:#625b53">Twoja opinia na Facebooku pomoże innym klientom wybrać sprawdzony wynajem i pozwoli nam rozwijać DIAGRENT.</p>
<a href="{{review_url}}" style="display:inline-block;background:#e8792d;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:7px">Wystaw opinię na Facebooku</a>
</td></tr></table>
<!-- REVIEW_BLOCK_END -->
<p style="margin:16px 0 0">Będzie nam miło, jeśli skorzystasz z naszych usług ponownie.</p>
$completion$
),
(
 'rejection',
 'Odrzucenie wynajmu',
 'Informacja o wynajmie – DIAGRENT',
 $rejection$
<p style="margin:0 0 14px">Dzień dobry {{customer_name}},</p>
<p style="margin:0 0 16px">Niestety, nie możemy zrealizować wynajmu sprzętu <b>{{product_name}}</b> w wybranym terminie.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;background:#fff8f1;border:1px solid #f1dfcf">
<tr><td style="padding:15px 16px">
<p style="margin:0 0 8px;font-size:12px;font-weight:700;color:#8b6a51;text-transform:uppercase">Termin zapytania</p>
<p style="margin:0;font-size:14px;line-height:1.6"><b>Od:</b> {{start_date}}<br><b>Do:</b> {{end_date}}</p>
</td></tr></table>
$rejection$
),
(
 'date_changed',
 'Zmiana terminu wynajmu',
 'Zmiana terminu wynajmu – DIAGRENT',
 $date_changed$
<p style="margin:0 0 14px">Dzień dobry {{customer_name}},</p>
<p style="margin:0 0 16px">Zgodnie z wcześniejszą rozmową telefoniczną potwierdzamy zmianę terminu wynajmu sprzętu <b>{{product_name}}</b>.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;background:#fff8f1;border:1px solid #f1dfcf">
<tr><td style="padding:15px 16px">
<p style="margin:0 0 8px;font-size:12px;font-weight:700;color:#8b6a51;text-transform:uppercase">Nowy termin wynajmu</p>
<p style="margin:0;font-size:14px;line-height:1.6"><b>Od:</b> {{start_date}}<br><b>Do:</b> {{end_date}}<br><b>Czynsz:</b> {{total_price}}<br><b>Kaucja:</b> {{deposit}}</p>
</td></tr></table>
$ date_changed $
)
on conflict (code) do update
set name = excluded.name,
    subject = excluded.subject,
    html_body = excluded.html_body,
    updated_at = now();
