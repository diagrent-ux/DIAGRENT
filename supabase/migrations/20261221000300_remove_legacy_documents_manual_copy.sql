-- Remove the obsolete instruction explanation from the stored documents email template.
-- The actual attached manual, when available, is reported from the attachment list at send time.
update public.rental_email_templates
set html_body = replace(
  replace(
    html_body,
    '<p style="margin:18px 0 0"><b>Instrukcja obsługi:</b> jeżeli do produktu przypisano instrukcję producenta, została dołączona jako osobny plik PDF. W przeciwnym razie instrukcja i informacje dotyczące konkretnego egzemplarza zostaną przekazane najpóźniej przy wydaniu sprzętu.</p>',
    ''
  ),
  '<p>Jeżeli do produktu przypisano instrukcję producenta, została dołączona jako osobny plik PDF. W przeciwnym razie instrukcja i informacje dotyczące konkretnego egzemplarza zostaną przekazane najpóźniej przy wydaniu sprzętu.</p>',
  ''
),
updated_at = now()
where code = 'documents'
  and html_body ilike '%jeżeli do produktu przypisano instrukcję producenta%';
