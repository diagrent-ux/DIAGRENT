insert into public.rental_email_templates (code,name,subject,html_body)
values (
 'date_changed',
 'Zmiana terminu wynajmu',
 'Zmiana terminu Twojego wynajmu – DIAGRENT',
 '<p>Dzień dobry {{customer_name}},</p><p>Po wcześniejszym kontakcie telefonicznym potwierdzamy zmianę terminu wynajmu sprzętu <b>{{product_name}}</b>.</p><p><b>Nowy termin:</b><br>Od: {{start_date}}<br>Do: {{end_date}}</p><p>W razie pytań skontaktuj się z nami:<br>Telefon: {{company_phone}}<br>Mail: {{company_email}}</p><p>Pozdrawiamy,<br>DIAGRENT</p>'
)
on conflict (code) do update set
 name=excluded.name,
 subject=excluded.subject,
 html_body=excluded.html_body,
 updated_at=now();
