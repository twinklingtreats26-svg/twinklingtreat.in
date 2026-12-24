-- Twinkling Treats — Phase 1: identity and catalogue foundation
-- Apply only to a new Supabase project after reviewing this migration.
-- Currency is stored as integer paise; timezone is Asia/Kolkata.

begin;

create extension if not exists pgcrypto with schema extensions;

create type public.app_role as enum (
  'super_admin', 'admin', 'order_manager', 'content_manager'
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.user_roles (
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.app_role not null,
  created_at timestamptz not null default now(),
  primary key (user_id, role)
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  description text,
  sort_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  category_id uuid references public.categories(id) on delete set null,
  name text not null,
  slug text not null unique,
  description text,
  active boolean not null default true,
  featured boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  label text not null,
  price_paise integer not null check (price_paise >= 0),
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (product_id, label)
);

create table public.product_images (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  storage_path text not null,
  alt_text text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  unique (storage_path)
);

create index products_catalogue_idx
  on public.products (active, sort_order, name);
create index product_variants_product_idx
  on public.product_variants (product_id, active, sort_order);
create index product_images_product_idx
  on public.product_images (product_id, sort_order);

create or replace function public.has_role(required_roles public.app_role[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles ur
    where ur.user_id = (select auth.uid())
      and ur.role = any(required_roles)
  );
$$;

revoke all on function public.has_role(public.app_role[]) from public;
grant execute on function public.has_role(public.app_role[]) to authenticated;

alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.product_variants enable row level security;
alter table public.product_images enable row level security;

-- A signed-in customer can read and update only their own basic profile.
create policy "profiles_select_own_or_admin"
on public.profiles for select to authenticated
using (id = (select auth.uid()) or public.has_role(array['super_admin','admin']::public.app_role[]));

create policy "profiles_update_own_or_admin"
on public.profiles for update to authenticated
using (id = (select auth.uid()) or public.has_role(array['super_admin','admin']::public.app_role[]))
with check (id = (select auth.uid()) or public.has_role(array['super_admin','admin']::public.app_role[]));

-- Role assignments are readable by the user and administrators, but never
-- writable through the browser. Bootstrap the first super_admin in SQL Editor.
create policy "roles_select_self_or_admin"
on public.user_roles for select to authenticated
using (user_id = (select auth.uid()) or public.has_role(array['super_admin','admin']::public.app_role[]));

create policy "categories_public_read_active"
on public.categories for select to anon, authenticated
using (active or public.has_role(array['super_admin','admin','content_manager']::public.app_role[]));

create policy "categories_admin_manage"
on public.categories for all to authenticated
using (public.has_role(array['super_admin','admin','content_manager']::public.app_role[]))
with check (public.has_role(array['super_admin','admin','content_manager']::public.app_role[]));

create policy "products_public_read_active"
on public.products for select to anon, authenticated
using (active or public.has_role(array['super_admin','admin','content_manager']::public.app_role[]));

create policy "products_admin_manage"
on public.products for all to authenticated
using (public.has_role(array['super_admin','admin','content_manager']::public.app_role[]))
with check (public.has_role(array['super_admin','admin','content_manager']::public.app_role[]));

create policy "variants_public_read_active"
on public.product_variants for select to anon, authenticated
using (
  active and exists (
    select 1 from public.products p
    where p.id = product_id and p.active
  )
  or public.has_role(array['super_admin','admin','content_manager']::public.app_role[])
);

create policy "variants_admin_manage"
on public.product_variants for all to authenticated
using (public.has_role(array['super_admin','admin','content_manager']::public.app_role[]))
with check (public.has_role(array['super_admin','admin','content_manager']::public.app_role[]));

create policy "product_images_public_read"
on public.product_images for select to anon, authenticated
using (
  exists (select 1 from public.products p where p.id = product_id and p.active)
  or public.has_role(array['super_admin','admin','content_manager']::public.app_role[])
);

create policy "product_images_admin_manage"
on public.product_images for all to authenticated
using (public.has_role(array['super_admin','admin','content_manager']::public.app_role[]))
with check (public.has_role(array['super_admin','admin','content_manager']::public.app_role[]));

grant select on public.categories, public.products, public.product_variants, public.product_images to anon, authenticated;
grant select, update on public.profiles to authenticated;
grant select on public.user_roles to authenticated;
grant insert, update, delete on public.categories, public.products, public.product_variants, public.product_images to authenticated;

commit;

-- Bootstrap after creating the first administrator through Supabase Auth:
-- insert into public.user_roles (user_id, role)
-- values ('<AUTH_USER_UUID>', 'super_admin');
