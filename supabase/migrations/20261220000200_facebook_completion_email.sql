-- Keep the completion email explicitly Facebook-focused without requiring a review URL.
update public.rental_email_templates
set subject = 'Dziękujemy za skorzystanie z DIAGRENT',
    html_body = '<p>Dzień dobry {{customer_name}},</p><p>Dziękujemy za skorzystanie z wynajmu sprzętu <b>{{product_name}}</b>. Mamy nadzieję, że wszystko przebiegło pomyślnie.</p><p>Będzie nam bardzo miło, jeśli podzielisz się opinią o DIAGRENT na Facebooku: <a href="{{review_url}}">Wystaw opinię na Facebooku</a>.</p><p>Dziękujemy i zapraszamy ponownie!<br>DIAGRENT</p>',
    updated_at = now()
where code = 'completion';
