# Twinkling Treats — implementation workspace

This branch contains the first, additive stage of the Supabase migration. The existing
storefront files are intentionally unchanged.

## Current stage

- Supabase PostgreSQL foundation for administrator roles, profiles, categories,
  products, variants, and product image metadata.
- Row Level Security enabled on every table in the migration.
- Public catalogue reads are limited to active records.
- Catalogue writes require an administrator/content-manager role.
- Prices use integer paise (₹1 = 100 paise).

## Before applying the migration

1. Create a Supabase project in the intended account and region.
2. Review `supabase/migrations/202612230001_catalogue_foundation.sql`.
3. Apply it to a new project only; do not run blindly against an existing schema.
4. Create the first admin through Supabase Auth, then add their UUID to
   `public.user_roles` using the SQL Editor and the commented bootstrap statement.
5. Configure the site with the Supabase project URL and publishable/anon key only.
   Never place a service-role key or payment secret in browser code.

## Not yet implemented

Orders, guest tracking, checkout Edge Functions, Razorpay webhooks, customer CRM,
admin screens, Storage policies, and storefront integration are deliberately deferred
to later stages. They require additional schema and operational decisions and must be
tested before they are connected to the live customer journey.

## Operational decisions still needed

- Online payment policy: full payment, or a deposit for custom cakes with balance due later.
- Delivery coverage: administrator-maintained PIN-code zones and fees, or another
  explicitly defined Pune delivery boundary.
- Supabase project URL and publishable key (share only the public key; never share
  service-role credentials).
