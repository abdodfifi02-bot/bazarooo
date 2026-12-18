-- SELLORA Global Social Commerce Upgrade — Markets, Currencies, Store Profiles, Bank Privacy & Social Sharing
-- Non-destructive incremental migration on top of 001_sellora_schema.sql

-- 1. GLOBAL CURRENCIES
create table if not exists public.currencies (
  id text primary key default gen_random_uuid()::text,
  code text not null unique,
  symbol text not null,
  symbol_en text not null,
  name_ar text not null,
  name_fr text not null,
  name_en text not null,
  decimal_places int not null default 2 check (decimal_places >= 0 and decimal_places <= 4),
  is_active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. GLOBAL COUNTRIES, REGIONS & CITIES
create table if not exists public.countries (
  id text primary key default gen_random_uuid()::text,
  code text not null unique,
  name_ar text not null,
  name_fr text not null,
  name_en text not null,
  phone_prefix text not null default '',
  default_currency text not null default 'USD',
  payment_methods text[] not null default '{"bank_transfer","paypal"}',
  delivery_available boolean not null default true,
  marketplace_enabled boolean not null default true,
  is_active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.regions (
  id text primary key default gen_random_uuid()::text,
  country_code text not null references public.countries(code) on delete cascade,
  name_ar text not null,
  name_fr text not null,
  name_en text not null,
  is_active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists idx_regions_country on public.regions(country_code);

create table if not exists public.cities (
  id text primary key default gen_random_uuid()::text,
  country_code text not null references public.countries(code) on delete cascade,
  region_id text references public.regions(id) on delete set null,
  name_ar text not null,
  name_fr text not null,
  name_en text not null,
  is_active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists idx_cities_country on public.cities(country_code);

-- 3. EXTEND PROFILES, STORES, PRODUCTS, ORDERS, PLANS, BANK ACCOUNTS
alter table public.profiles add column if not exists country_code text not null default 'MA';

alter table public.stores add column if not exists username text;
alter table public.stores add column if not exists country_code text not null default 'MA';
alter table public.stores add column if not exists region text not null default '';
alter table public.stores add column if not exists currency_code text not null default 'MAD';
alter table public.stores add column if not exists contact_email text;
alter table public.stores add column if not exists social_links jsonb not null default '{}';
alter table public.stores add column if not exists rating_avg numeric(3,2) not null default 0;
alter table public.stores add column if not exists rating_count int not null default 0;
create index if not exists idx_stores_country on public.stores(country_code);
create index if not exists idx_stores_currency on public.stores(currency_code);

alter table public.products add column if not exists currency_code text not null default 'MAD';
create index if not exists idx_products_currency on public.products(currency_code);

alter table public.orders add column if not exists shipping_country text not null default 'MA';
alter table public.orders add column if not exists currency_code text not null default 'MAD';

alter table public.subscription_plans add column if not exists currency_code text not null default 'MAD';

alter table public.bank_accounts add column if not exists country_code text not null default 'MA';
alter table public.bank_accounts add column if not exists currency_code text not null default 'MAD';

alter table public.bank_transfer_requests add column if not exists currency_code text not null default 'MAD';

alter table public.platform_settings add column if not exists default_country_code text not null default 'MA';
alter table public.platform_settings add column if not exists platform_name text not null default 'SELLORA';

-- 4. STORE REVIEWS
create table if not exists public.store_reviews (
  id text primary key default gen_random_uuid()::text,
  store_id text not null references public.stores(id) on delete cascade,
  user_id text not null references public.profiles(id) on delete cascade,
  author_name text not null,
  rating int not null check (rating >= 1 and rating <= 5),
  comment text not null default '',
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists idx_store_reviews_store on public.store_reviews(store_id);

-- 5. SOCIAL SHARE EVENTS
create table if not exists public.share_events (
  id text primary key default gen_random_uuid()::text,
  target_type text not null check (target_type in ('home', 'product', 'store', 'video', 'creator', 'offer')),
  target_id text not null,
  store_id text references public.stores(id) on delete set null,
  product_id text references public.products(id) on delete set null,
  video_id text references public.product_videos(id) on delete set null,
  creator_id text references public.creators(id) on delete set null,
  platform text not null check (platform in ('whatsapp', 'facebook', 'messenger', 'instagram', 'tiktok', 'telegram', 'x', 'copy_link', 'native')),
  user_id text references public.profiles(id) on delete set null,
  country_code text,
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists idx_share_events_store on public.share_events(store_id);
create index if not exists idx_share_events_target on public.share_events(target_type, target_id);

-- 6. BANK PRIVACY: RESTRICT FULL ACCOUNT NUMBERS & EXPOSE MASKED VIEW
drop policy if exists "Public read active banks" on public.bank_accounts;
create policy "Admin full bank access" on public.bank_accounts
  for all using (public.is_admin());

create or replace view public.bank_accounts_masked as
select
  id,
  bank_code,
  bank_name,
  logo_url,
  account_holder,
  country_code,
  currency_code,
  concat('•••• •••• •••• ', right(regexp_replace(coalesce(rib, ''), '\s+', '', 'g'), 4)) as masked_rib,
  case
    when coalesce(iban, '') <> '' then concat(left(regexp_replace(iban, '\s+', '', 'g'), 4), ' •••• •••• •••• ', right(regexp_replace(iban, '\s+', '', 'g'), 4))
    else ''
  end as masked_iban,
  sort_order,
  is_active,
  updated_at
from public.bank_accounts
where is_active = true;

-- Restricted RPC: reveals full transfer details only to authenticated SELLER or ADMIN for an active bank
create or replace function public.get_bank_account_instructions(target_bank_id text)
returns table (
  id text,
  bank_code text,
  bank_name text,
  logo_url text,
  account_holder text,
  rib text,
  iban text,
  swift_bic text,
  country_code text,
  currency_code text,
  instructions_ar text,
  instructions_fr text,
  instructions_en text
)
language plpgsql
security definer
as $$
begin
  if not exists (
    select 1 from public.profiles
    where profiles.id = auth.uid()::text and profiles.role in ('SELLER', 'ADMIN')
  ) then
    raise exception 'Unauthorized bank detail request';
  end if;

  return query
  select
    b.id, b.bank_code, b.bank_name, b.logo_url, b.account_holder,
    b.rib, b.iban, b.swift_bic, b.country_code, b.currency_code,
    b.instructions_ar, b.instructions_fr, b.instructions_en
  from public.bank_accounts b
  where b.id = target_bank_id and b.is_active = true;
end;
$$;

-- RLS for new tables
alter table public.currencies enable row level security;
alter table public.countries enable row level security;
alter table public.regions enable row level security;
alter table public.cities enable row level security;
alter table public.store_reviews enable row level security;
alter table public.share_events enable row level security;

create policy "Public read active currencies" on public.currencies for select using (is_active = true or public.is_admin());
create policy "Admin manage currencies" on public.currencies for all using (public.is_admin());

create policy "Public read active countries" on public.countries for select using (is_active = true or public.is_admin());
create policy "Admin manage countries" on public.countries for all using (public.is_admin());

create policy "Public read active regions" on public.regions for select using (is_active = true or public.is_admin());
create policy "Admin manage regions" on public.regions for all using (public.is_admin());

create policy "Public read active cities" on public.cities for select using (is_active = true or public.is_admin());
create policy "Admin manage cities" on public.cities for all using (public.is_admin());

create policy "Public read store reviews" on public.store_reviews for select using (true);
create policy "Auth insert store reviews" on public.store_reviews for insert with check (auth.uid()::text = user_id);

create policy "Public insert share events" on public.share_events for insert with check (true);
create policy "Seller or admin read share events" on public.share_events
  for select using (
    public.is_admin() or exists (
      select 1 from public.stores s where s.id = share_events.store_id and s.owner_id = auth.uid()::text
    )
  );
