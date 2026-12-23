# Twinkling Treats — implementation workspace

This branch is isolated from `main`; it is not published until a separately approved merge/deployment.

## Development assets
- Catalogue, roles, customers, orders, payment ledger, delivery zones, blackout dates and audit schema.
- Admin sign-in and catalogue editor for products, categories, variants and product photographs.
- Product image Storage bucket migration.
- Customer enquiry CRM table and `submit-enquiry` Edge Function.
- `admin-order-transition` Edge Function with role checks and atomic status-history/audit writes.
- `razorpay-webhook` Edge Function with raw-body HMAC signature verification and duplicate event protection.

## Database migrations
Apply in order after inspecting the target project:
1. `202612230001_catalogue_foundation.sql`
2. `202612230002_orders_delivery.sql`
3. `202612230003_product_image_storage.sql`
4. `202612230004_secure_workflows_and_enquiries.sql`

Migration 004 revokes direct authenticated order updates and removes public access to the full order_settings row. Do not apply blindly if schema differs. No migration was run by this repository change.

## Edge Functions and secrets
Deploy `admin-order-transition`, `submit-enquiry`, and `razorpay-webhook`.
Configure secrets only in Supabase Edge Function secrets: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `RAZORPAY_WEBHOOK_SECRET`.
Never place service-role or Razorpay secrets in frontend code, GitHub or chat. Configure Razorpay webhook URL to the deployed `razorpay-webhook` function and subscribe to `payment.captured`.

## Not yet production-complete
- Guest checkout and Razorpay order creation are not implemented; do not enable paid checkout yet.
- Public storefront still uses its existing static catalogue and WhatsApp enquiry bag; database catalogue sync and checkout UI integration remain.
- Customer CRM UI, delivery-zone/settings management, inventory, coupons, reports, notifications, refund flows and final accessibility/regression tests remain.
- Razorpay webhook needs sandbox verification, failure/refund events and reconciliation testing.
- Admin order status UI calls the secure Edge Function; deploy it and apply migration 004 before using status changes.
- Test migrations/functions in a disposable environment before production.

## Current business assumptions
INR (integer paise), Asia/Kolkata, guest checkout, custom cake deposit default 50%, 24-hour minimum lead, 60-day advance booking. Confirm all business rules before checkout.
