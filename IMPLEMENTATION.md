# Twinkling Treats — implementation workspace

This branch is the isolated implementation workspace. The live `main` branch and existing storefront files have not been changed.

## Implemented in this branch

### Phase 1 — catalogue and access foundation
- Profiles and roles: `super_admin`, `admin`, `order_manager`, and `content_manager`.
- Categories, products, variants, and product image metadata.
- Row Level Security policies for public active catalogue reads and role-gated catalogue management.
- INR prices represented as integer paise.

### Phase 2 — orders and delivery data foundation
- Guest-customer CRM identity records, orders, item price snapshots, order notes, and status history.
- Payment ledger and webhook-event idempotency table.
- Delivery PIN-code zones, configurable delivery fees, and blackout dates.
- Configurable custom-cake deposit percentage and lead-time settings.
- No direct anonymous table insert policies for orders or payments; guest checkout must use validated Edge Functions.

## Business rules currently assumed

- Regular catalogue products: full online payment.
- Custom cakes: configurable advance deposit (database default 50%); remaining balance tracked separately.
- Delivery: staff-configured PIN-code zones, delivery charges, and blackout dates.
- Guest checkout; no customer account required.
- Currency: INR (integer paise); timezone: Asia/Kolkata.

These are implementation defaults, not live business configuration. Confirm the final deposit percentage, lead time, delivery windows, cancellation/refund rules, and zone list before enabling checkout.

## Before applying migrations

1. Create a Supabase project in the intended account and region.
2. Review both SQL files in `supabase/migrations/`.
3. Apply to a new project only, or adapt after inspecting any existing schema.
4. Create the first administrator through Supabase Auth, then insert that user's UUID into `public.user_roles` as `super_admin` using the SQL Editor.
5. Configure only the Supabase project URL and publishable/anon key in browser code. Never expose service-role or Razorpay secret keys.
6. Review RLS and test authorization with anonymous, ordinary authenticated, and each staff role before using customer data.

## Not yet live

No Supabase project has been provisioned and neither migration has been executed. No Edge Functions, Razorpay integration, Storage buckets/policies, email provider, or live admin/customer UI is connected. No deployment has occurred.

## Next engineering stages

1. Validate and test the SQL migrations in a disposable Supabase project; refine policies and constraints.
2. Build admin authentication and role-aware admin dashboard.
3. Implement server-side guest checkout, price calculation, delivery validation, order tracking, and order status transitions.
4. Add Razorpay order creation and signed webhook verification; never trust browser payment callbacks.
5. Add product image Storage policies, customer enquiry/custom-cake workflows, CRM, notifications, and reporting.
6. Integrate the existing storefront incrementally, preserving WhatsApp, feedback, and current customer-facing behavior.
7. Run security, accessibility, responsive, payment sandbox, and regression tests before requesting production deployment approval.

## Required configuration before live checkout

- Supabase project URL and publishable key (public key only).
- Admin identity to bootstrap in Supabase Auth.
- Confirm custom cake deposit percentage (current database default: 50%).
- Confirm minimum lead time, delivery windows, and delivery zone/PIN-code list.
- Confirm cancellation, refund, and balance-payment process.
- Razorpay credentials must be configured only as server-side Supabase secrets.


## Supabase project configuration added

The supplied project URL and browser-safe publishable key are configured in
`js/supabase-config.js`. The key is intended for public browser use and does not
grant privileged access by itself; database RLS remains essential.

## Initial admin UI added

- `/admin/login.html`: Supabase Auth email/password sign-in.
- `/admin/dashboard.html`: initial catalogue and recent-order overview.
- `/admin/admin.css`: responsive styling using the existing blush/rose/ivory brand palette.
- `js/admin.js`: session and role check, dashboard reads, and basic order status update UI.

The admin UI depends on the SQL migrations being applied and an Auth user being
assigned an authorized role. It is not production-ready yet: status updates currently
write the order row directly and the next hardening step must move transitions into a
server-side function that validates allowed transitions and writes status history
atomically. Product editing, customer CRM, payment processing, and full order detail
views remain future stages.

No database migration has been run and no live deployment has occurred.
