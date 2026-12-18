-- SELLORA Social Commerce Platform — Supabase PostgreSQL Schema, RLS & Storage Policies
-- Run in Supabase SQL Editor when connecting an external Supabase project.

create extension if not exists "pgcrypto";

-- 1. PROFILES
create table if not exists public.profiles (
  -- Auth link: profiles.id holds the Supabase Auth user id as text. Enforced by the auth sync trigger (migration 004), not a FK, because text cannot reference the uuid auth.users.id.
  id text primary key,
  email text not null unique,
  full_name text not null,
  phone text,
  role text not null default 'CUSTOMER' check (role in ('CUSTOMER', 'SELLER', 'CREATOR', 'ADMIN')),
  avatar_url text,
  city text default 'Casablanca',
  preferred_lang text default 'ar' check (preferred_lang in ('ar', 'fr', 'en')),
  is_suspended boolean not null default false,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. CATEGORIES
create table if not exists public.categories (
  id text primary key default gen_random_uuid()::text,
  slug text not null unique,
  name_ar text not null,
  name_fr text not null,
  name_en text not null,
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. STORES
create table if not exists public.stores (
  id text primary key default gen_random_uuid()::text,
  owner_id text not null references public.profiles(id) on delete cascade,
  name text not null,
  slug text not null unique,
  description text not null default '',
  city text not null default 'Casablanca',
  whatsapp_phone text not null,
  logo_url text,
  banner_url text,
  is_verified boolean not null default false,
  is_active boolean not null default true,
  followers_count int not null default 0,
  visits_count int not null default 0,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_stores_owner on public.stores(owner_id);
create index if not exists idx_stores_demo on public.stores(is_demo);

-- 4. CREATORS
create table if not exists public.creators (
  id text primary key default gen_random_uuid()::text,
  user_id text not null references public.profiles(id) on delete cascade,
  display_name text not null,
  handle text not null unique,
  bio text not null default '',
  avatar_url text,
  specialty text not null default 'Tech & Lifestyle',
  followers_count int not null default 0,
  commission_rate numeric(5,2) not null default 8.00,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 5. PRODUCTS
create table if not exists public.products (
  id text primary key default gen_random_uuid()::text,
  store_id text not null references public.stores(id) on delete cascade,
  category_id text not null references public.categories(id),
  title_ar text not null,
  title_fr text not null,
  title_en text not null,
  description_ar text not null default '',
  description_fr text not null default '',
  description_en text not null default '',
  price_mad numeric(10,2) not null check (price_mad >= 0),
  discount_percent int not null default 0 check (discount_percent >= 0 and discount_percent <= 90),
  stock int not null default 0 check (stock >= 0),
  images text[] not null default '{}',
  is_active boolean not null default true,
  favorites_count int not null default 0,
  views_count int not null default 0,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_products_store on public.products(store_id);
create index if not exists idx_products_category on public.products(category_id);
create index if not exists idx_products_demo on public.products(is_demo);

-- 6. PRODUCT VIDEOS
create table if not exists public.product_videos (
  id text primary key default gen_random_uuid()::text,
  product_id text not null references public.products(id) on delete cascade,
  store_id text not null references public.stores(id) on delete cascade,
  creator_id text references public.creators(id) on delete set null,
  title_ar text not null,
  title_fr text not null,
  title_en text not null,
  video_url text,
  poster_url text,
  duration_seconds int not null default 15,
  likes_count int not null default 0,
  comments_count int not null default 0,
  saves_count int not null default 0,
  views_count int not null default 0,
  affiliate_code text,
  is_active boolean not null default true,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_videos_product on public.product_videos(product_id);
create index if not exists idx_videos_demo on public.product_videos(is_demo);

-- 7. SUBSCRIPTION PLANS
create table if not exists public.subscription_plans (
  id text primary key default gen_random_uuid()::text,
  code text not null unique,
  name_ar text not null,
  name_fr text not null,
  name_en text not null,
  price_mad numeric(10,2) not null check (price_mad >= 0),
  duration_days int not null default 30,
  max_products int not null default 20,
  allow_video boolean not null default false,
  priority_visibility boolean not null default false,
  promo_tools boolean not null default false,
  features_ar text[] not null default '{}',
  features_fr text[] not null default '{}',
  features_en text[] not null default '{}',
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 8. SUBSCRIPTIONS
create table if not exists public.subscriptions (
  id text primary key default gen_random_uuid()::text,
  seller_id text not null references public.profiles(id) on delete cascade,
  store_id text references public.stores(id) on delete set null,
  plan_id text not null references public.subscription_plans(id),
  status text not null check (status in ('Pending', 'Active', 'Rejected', 'Expired', 'Cancelled')),
  payment_method text not null check (payment_method in ('paypal', 'bank_transfer')),
  starts_at timestamptz,
  expires_at timestamptz,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_subscriptions_seller on public.subscriptions(seller_id);

-- 9. PAYMENTS
create table if not exists public.payments (
  id text primary key default gen_random_uuid()::text,
  subscription_id text not null references public.subscriptions(id) on delete cascade,
  seller_id text not null references public.profiles(id) on delete cascade,
  plan_id text not null references public.subscription_plans(id),
  provider text not null check (provider in ('paypal', 'bank_transfer')),
  transaction_id text unique,
  amount numeric(10,2) not null,
  currency text not null default 'MAD',
  status text not null check (status in ('pending', 'completed', 'failed', 'cancelled', 'refunded', 'disputed')),
  paid_at timestamptz,
  raw_payload jsonb,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 10. BANK ACCOUNTS
create table if not exists public.bank_accounts (
  id text primary key default gen_random_uuid()::text,
  bank_code text not null,
  bank_name text not null,
  logo_url text,
  account_holder text not null,
  rib text not null,
  iban text,
  swift_bic text,
  instructions_ar text not null default '',
  instructions_fr text not null default '',
  instructions_en text not null default '',
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 11. BANK TRANSFER REQUESTS
create table if not exists public.bank_transfer_requests (
  id text primary key default gen_random_uuid()::text,
  subscription_id text not null references public.subscriptions(id) on delete cascade,
  seller_id text not null references public.profiles(id) on delete cascade,
  store_id text references public.stores(id) on delete set null,
  plan_id text not null references public.subscription_plans(id),
  destination_bank_id text references public.bank_accounts(id) on delete set null,
  transfer_amount numeric(10,2) not null,
  transfer_reference text not null,
  transfer_date date not null,
  sending_bank text not null,
  notes text,
  proof_path text not null,
  proof_filename text not null,
  proof_mime text not null,
  status text not null default 'Pending' check (status in ('Pending', 'Approved', 'Rejected', 'ProofRequested')),
  rejection_reason text,
  admin_note text,
  reviewed_by text references public.profiles(id),
  reviewed_at timestamptz,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_transfers_status on public.bank_transfer_requests(status);
create index if not exists idx_transfers_demo on public.bank_transfer_requests(is_demo);

-- 12. ORDERS & ORDER ITEMS
create table if not exists public.orders (
  id text primary key default gen_random_uuid()::text,
  customer_id text references public.profiles(id) on delete set null,
  store_id text not null references public.stores(id) on delete cascade,
  customer_name text not null,
  customer_phone text not null,
  shipping_city text not null,
  shipping_address text not null,
  total_mad numeric(10,2) not null,
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'shipped', 'delivered', 'cancelled')),
  affiliate_code text,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.order_items (
  id text primary key default gen_random_uuid()::text,
  order_id text not null references public.orders(id) on delete cascade,
  product_id text not null references public.products(id) on delete cascade,
  quantity int not null default 1 check (quantity > 0),
  unit_price_mad numeric(10,2) not null,
  created_at timestamptz not null default now()
);

-- 13. AFFILIATE LINKS
create table if not exists public.affiliate_links (
  id text primary key default gen_random_uuid()::text,
  creator_id text not null references public.creators(id) on delete cascade,
  product_id text not null references public.products(id) on delete cascade,
  code text not null unique,
  clicks_count int not null default 0,
  conversions_count int not null default 0,
  earnings_mad numeric(10,2) not null default 0,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 14. NOTIFICATIONS
create table if not exists public.notifications (
  id text primary key default gen_random_uuid()::text,
  user_id text not null references public.profiles(id) on delete cascade,
  title_ar text not null,
  title_fr text not null,
  title_en text not null,
  body_ar text not null,
  body_fr text not null,
  body_en text not null,
  type text not null default 'system',
  is_read boolean not null default false,
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists idx_notifications_user on public.notifications(user_id);

-- 15. PLATFORM SETTINGS
create table if not exists public.platform_settings (
  id text primary key default 'global',
  demo_mode_enabled boolean not null default true,
  default_currency text not null default 'MAD',
  default_language text not null default 'ar',
  support_whatsapp text not null default '+212600000000',
  updated_at timestamptz not null default now()
);

-- 16. ADMIN AUDIT LOGS
create table if not exists public.admin_audit_logs (
  id text primary key default gen_random_uuid()::text,
  admin_id text not null references public.profiles(id),
  action text not null,
  target_type text not null,
  target_id text,
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);

-- ROW LEVEL SECURITY
alter table public.profiles enable row level security;
alter table public.stores enable row level security;
alter table public.products enable row level security;
alter table public.product_videos enable row level security;
alter table public.orders enable row level security;
alter table public.subscriptions enable row level security;
alter table public.payments enable row level security;
alter table public.bank_transfer_requests enable row level security;
alter table public.bank_accounts enable row level security;
alter table public.notifications enable row level security;
alter table public.admin_audit_logs enable row level security;

create or replace function public.is_admin() returns boolean as $$
  select exists (
    select 1 from public.profiles where id = auth.uid()::text and role = 'ADMIN'
  );
$$ language sql security definer;

-- Public read policies for catalog & active banks
create policy "Public read active products" on public.products for select using (is_active = true);
create policy "Public read active videos" on public.product_videos for select using (is_active = true);
create policy "Public read active stores" on public.stores for select using (is_active = true);
create policy "Public read active banks" on public.bank_accounts for select using (is_active = true);

-- Restricted payment proof access: only submitting seller or admin
create policy "Seller or admin reads transfer requests" on public.bank_transfer_requests
  for select using (seller_id = auth.uid()::text or public.is_admin());
create policy "Seller inserts own transfer request" on public.bank_transfer_requests
  for insert with check (seller_id = auth.uid()::text);
create policy "Admin updates transfer requests" on public.bank_transfer_requests
  for update using (public.is_admin());

-- Storage Buckets
insert into storage.buckets (id, name, public) values
  ('product-images', 'product-images', true),
  ('product-videos', 'product-videos', true),
  ('payment-proofs', 'payment-proofs', false),
  ('bank-logos', 'bank-logos', true),
  ('store-assets', 'store-assets', true),
  ('profile-images', 'profile-images', true)
on conflict (id) do nothing;

-- Payment Proofs Storage Policy (Private bucket)
create policy "Sellers upload own payment proof" on storage.objects
  for insert with check (bucket_id = 'payment-proofs' and auth.uid()::text = (storage.foldername(name))[1]);
create policy "Seller or Admin reads payment proof" on storage.objects
  for select using (bucket_id = 'payment-proofs' and (auth.uid()::text = (storage.foldername(name))[1] or public.is_admin()));
