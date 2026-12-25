alter table public.products
  add column if not exists weekday_prices jsonb not null default '{}'::jsonb;

alter table public.products
  drop constraint if exists products_weekday_prices_valid;

alter table public.products
  add constraint products_weekday_prices_valid
  check (
    jsonb_typeof(weekday_prices) = 'object'
    and not exists (
      select 1
      from jsonb_each(weekday_prices) as entry(key, value)
      where entry.key not in ('1','2','3','4','5','6','7')
         or jsonb_typeof(entry.value) <> 'number'
         or (entry.value #>> '{}')::numeric < 0
         or (entry.value #>> '{}')::numeric > 1000000
    )
  );

comment on column public.products.weekday_prices is
  'Optional per-weekday rental prices in PLN. Keys are ISO weekdays: 1=Monday ... 7=Sunday. Missing keys use daily_price.';
