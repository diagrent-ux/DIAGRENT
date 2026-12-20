-- Restore the documents email template when it is missing.
-- Preserve any existing admin-customized template.
insert into public.rental_email_templates (code, name, subject, html_body)
values (
  'documents',
  'Pakiet dokumentów',
  'Dokumenty dotyczące wynajmu – DIAGRENT',
  '<p>Dzień dobry {{customer_name}},</p><p>W załączeniu przekazujemy pakiet dokumentów dotyczących wynajmu sprzętu <b>{{product_name}}</b>.</p><p>Termin: {{start_date}} – {{end_date}}<br>Cena: {{total_price}}<br>Kaucja: {{deposit}}</p><p>Umowa i protokół zostaną przekazane do podpisu przy wydaniu sprzętu.</p><p>Pozdrawiamy,<br>DIAGRENT</p>'
)
on conflict (code) do nothing;
