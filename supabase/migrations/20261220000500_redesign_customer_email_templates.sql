-- Refresh the customer-facing confirmation and completion email designs.
insert into public.rental_email_templates (code, name, subject, html_body, updated_at)
values
(
  'confirmation',
  'Potwierdzenie wynajmu',
  'Twój wynajem jest potwierdzony! – DIAGRENT',
  $confirmation$
<div style="margin:0 auto;max-width:620px;background:#f7f4ef;padding:28px 14px;font-family:Arial,sans-serif;color:#292929">
<div style="background:#292929;padding:22px 26px;border-radius:16px 16px 0 0;color:#fff"><div style="font-size:23px;font-weight:800;letter-spacing:2px">DIA<span style="color:#f28b35">G</span>RENT</div><div style="margin-top:12px;color:#f6b27f;font-size:12px;font-weight:bold;letter-spacing:1px">POTWIERDZENIE WYNAJMU</div><h1 style="margin:8px 0 0;font-size:25px;line-height:1.25;color:#fff">Twój sprzęt jest zarezerwowany!</h1></div>
<div style="background:#fff;padding:26px;border:1px solid #e8e1d8;border-top:0;border-radius:0 0 16px 16px"><p style="font-size:16px">Dzień dobry {{customer_name}},</p><p>Dziękujemy za wybór DIAGRENT. Potwierdzamy wynajem:</p>
<div style="background:#fff8f1;border:1px solid #f1dfcf;border-radius:12px;padding:18px;margin:20px 0"><div style="font-size:12px;color:#8b6a51;text-transform:uppercase;font-weight:bold">Wynajmowany sprzęt</div><div style="font-size:19px;font-weight:bold;margin:5px 0 16px">{{product_name}}</div>
<table role="presentation" style="width:100%;border-collapse:collapse;font-size:14px"><tr><td style="padding:8px 0;color:#777;border-top:1px solid #eadfd4">Termin od</td><td style="padding:8px 0;text-align:right;font-weight:bold;border-top:1px solid #eadfd4">{{start_date}}</td></tr><tr><td style="padding:8px 0;color:#777;border-top:1px solid #eadfd4">Termin do</td><td style="padding:8px 0;text-align:right;font-weight:bold;border-top:1px solid #eadfd4">{{end_date}}</td></tr><tr><td style="padding:8px 0;color:#777;border-top:1px solid #eadfd4">Cena wynajmu</td><td style="padding:8px 0;text-align:right;font-weight:bold;border-top:1px solid #eadfd4">{{total_price}}</td></tr><tr><td style="padding:8px 0;color:#777;border-top:1px solid #eadfd4">Kaucja</td><td style="padding:8px 0;text-align:right;font-weight:bold;border-top:1px solid #eadfd4">{{deposit}}</td></tr></table></div>
<h3 style="font-size:16px;margin:22px 0 8px">Odbiór sprzętu</h3><p style="margin:0;line-height:1.6">Odbiór i zwrot osobisty w Grodzisku Wielkopolskim. Dokładny adres oraz godziny ustalimy z Tobą bezpośrednio przed odbiorem.</p>
<div style="margin:22px 0;padding:15px 17px;background:#f7f4ef;border-radius:10px;font-size:14px;line-height:1.8"><b>Masz pytania?</b><br>{{company_phone}}<br><a href="mailto:{{company_email}}" style="color:#c76527;text-decoration:none">{{company_email}}</a></div><p style="margin-bottom:0;line-height:1.6">Do zobaczenia!<br><b>Zespół DIAGRENT</b></p></div><div style="text-align:center;padding:16px;color:#89837c;font-size:11px">DIAGRENT · Wynajem sprzętu</div></div>
$confirmation$,
  now()
),
(
  'completion',
  'Zakończenie wynajmu',
  'Dziękujemy za wynajem! Podzielisz się opinią? – DIAGRENT',
  $completion$
<div style="margin:0 auto;max-width:620px;background:#f7f4ef;padding:28px 14px;font-family:Arial,sans-serif;color:#292929">
<div style="background:#292929;padding:22px 26px;border-radius:16px 16px 0 0;color:#fff"><div style="font-size:23px;font-weight:800;letter-spacing:2px">DIA<span style="color:#f28b35">G</span>RENT</div><div style="margin-top:12px;color:#f6b27f;font-size:12px;font-weight:bold;letter-spacing:1px">DZIĘKUJEMY!</div><h1 style="margin:8px 0 0;font-size:25px;line-height:1.25;color:#fff">Miło było Cię gościć.</h1></div>
<div style="background:#fff;padding:28px 26px;border:1px solid #e8e1d8;border-top:0;border-radius:0 0 16px 16px"><p style="font-size:16px">Dzień dobry {{customer_name}},</p><p style="line-height:1.7">Dziękujemy za skorzystanie z DIAGRENT i wynajem sprzętu <b>{{product_name}}</b>. Mamy nadzieję, że wszystko przebiegło pomyślnie, a sprzęt dobrze się sprawdził.</p>
<div style="margin:24px 0;padding:22px;background:#fff8f1;border:1px solid #f1dfcf;border-radius:12px;text-align:center"><div style="font-size:25px;color:#e8792d;letter-spacing:4px">★★★★★</div><h2 style="font-size:20px;margin:8px 0">Jak oceniasz wynajem?</h2><p style="font-size:14px;line-height:1.6;color:#625b53;margin:0 0 18px">Twoja opinia na Facebooku pomoże innym klientom wybrać sprawdzony wynajem i pozwoli nam rozwijać DIAGRENT.</p><p style="margin:0"><a href="{{review_url}}" style="display:inline-block;background:#e8792d;color:#fff;text-decoration:none;font-weight:bold;padding:13px 22px;border-radius:8px">Wystaw opinię na Facebooku</a></p></div>
<p style="line-height:1.7">Dziękujemy za zaufanie. Będzie nam miło, jeśli skorzystasz z naszych usług ponownie.</p><p style="margin-bottom:0;line-height:1.7">Pozdrawiamy,<br><b>Zespół DIAGRENT</b></p><div style="margin-top:22px;padding-top:16px;border-top:1px solid #eee8e0;font-size:13px;color:#777">{{company_phone}} · <a href="mailto:{{company_email}}" style="color:#c76527;text-decoration:none">{{company_email}}</a></div></div><div style="text-align:center;padding:16px;color:#89837c;font-size:11px">DIAGRENT · Wynajem sprzętu</div></div>
$completion$,
  now()
)
on conflict (code) do update
set name = excluded.name,
    subject = excluded.subject,
    html_body = excluded.html_body,
    updated_at = now();
