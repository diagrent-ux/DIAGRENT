-- Per-product progressive daily rental discounts.
-- Defaults implement: day 1 = 100%, day 2 = 90%, day 3 = 80%, day 4+ = 70%.
alter table public.products
  add column if not exists day2_discount_percent numeric(5,2) not null default 10
    check (day2_discount_percent between 0 and 100),
  add column if not exists day3_discount_percent numeric(5,2) not null default 20
    check (day3_discount_percent between 0 and 100),
  add column if not exists day4plus_discount_percent numeric(5,2) not null default 30
    check (day4plus_discount_percent between 0 and 100);
