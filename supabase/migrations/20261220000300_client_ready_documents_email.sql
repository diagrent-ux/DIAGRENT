-- Keep the customer-facing documents email aligned with the actual five PDF attachments.
-- Update existing installations as well as fresh databases.
insert into public.rental_email_templates (code, name, subject, html_body, updated_at)
values (
  'documents',
  'Pakiet dokumentów',
  'Dokumenty i informacje dotyczące wynajmu – DIAGRENT',
  '<p>Dzień dobry {{customer_name}},</p><p>W załączeniu przesyłamy pięć dokumentów dotyczących wynajmu sprzętu <b>{{product_name}}</b>: regulamin wynajmu, zasady bezpiecznego użytkowania, pouczenie i formularz odstąpienia od umowy, formularz reklamacyjny oraz formularz zgłoszenia awarii lub uszkodzenia.</p><p><b>Termin wynajmu:</b> {{start_date}} – {{end_date}}<br><b>Czynsz:</b> {{total_price}}<br><b>Kaucja:</b> {{deposit}}</p><p>Jeżeli do produktu przypisano instrukcję producenta, została dołączona jako osobny plik PDF. W przeciwnym razie instrukcja i informacje dotyczące konkretnego egzemplarza zostaną przekazane najpóźniej przy wydaniu sprzętu.</p><p><b>Odbiór i zwrot:</b> Grodzisk Wielkopolski. Dokładny adres i godziny przekażemy indywidualnie.</p><p>Umowa najmu oraz protokół wydania i zwrotu zostaną przygotowane do podpisu przy wydaniu sprzętu. Prosimy o zapoznanie się z załączonymi dokumentami przed odbiorem.</p><p>W razie pytań: {{company_phone}} · {{company_email}}</p><p>Pozdrawiamy,<br>DIAGRENT</p>',
  now()
)
on conflict (code) do update set
  name = excluded.name,
  subject = excluded.subject,
  html_body = excluded.html_body,
  updated_at = now();
