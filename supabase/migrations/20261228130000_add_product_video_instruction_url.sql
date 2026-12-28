-- Optional HTTPS link to a product-specific video instruction.
alter table public.products
  add column if not exists video_instruction_url text;

comment on column public.products.video_instruction_url is
  'Optional HTTPS link to the product video instruction, included in the customer documents email when present.';
