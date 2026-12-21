-- Publiczny, ograniczony odczyt linków społecznościowych używanych na stronie kontaktowej.
-- Ujawnia wyłącznie publiczny adres opinii na Facebooku; tabela ustawień e-mail pozostaje prywatna.
create or replace function public.public_contact_links()
returns table (facebook_url text)
language sql
stable
security definer
set search_path = public
as $$
  select nullif(btrim(res.review_url), '') as facebook_url
  from public.rental_email_settings as res
  where res.id = 1
  limit 1;
$$;

revoke all on function public.public_contact_links() from public;
grant execute on function public.public_contact_links() to anon, authenticated;
