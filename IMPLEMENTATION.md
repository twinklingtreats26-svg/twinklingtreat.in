# Twinkling Treats — implementation workspace

This branch is isolated from `main`. Changes here are not live until a separately approved merge/deployment.

## Current architecture
- Existing static HTML/CSS/vanilla JavaScript storefront and GitHub Pages hosting.
- Supabase PostgreSQL, Auth, Storage and Edge Functions.
- Guest checkout; no customer account is required.
- Admin dashboard under `/admin/`, with role-based access.
- INR amounts stored as integer paise; business timezone Asia/Kolkata.
- Razorpay is deliberately held for the final payment activation stage.

## Development assets
- Catalogue, roles, customers, orders, payments, delivery zones, blackout dates and audit schema.
- Admin sign-in, catalogue editor, categories, variants and product image uploads.
- Enquiry CRM with explicit enquiry-to-customer linking, customer directory with internal segmentation tags, and append-only customer interaction timeline with an upcoming/overdue follow-up queue.
- Delivery-zone, blackout-date and booking-settings administration, including an atomic per-day order cap (0 = unlimited). Guest checkout reserves a date slot server-side; cancellation releases it. Quotation requests do not consume order capacity.
- Inventory tracking, stock adjustment RPC, movement history and order-confirmation stock reservation/cancellation release.
- Coupon administration and atomic server-side checkout validation/redemption with total-use and per-customer limits.
- Payment ledger and reporting screen; settlement reconciliation remains pending.
- Guest order tracking endpoint using a hashed, expiring tracking token.
- Administrator-reviewed quotation workflow with private PDF storage and explicit approval.
- Storefront catalogue sync, variant selection, guest order submission and private customer order tracking page.

## Database migrations
Apply only after checking the target Supabase project and in this order:
1. `202612230001_catalogue_foundation.sql`
2. `202612230002_orders_delivery.sql`
3. `202612230003_product_image_storage.sql`
4. `202612230004_secure_workflows_and_enquiries.sql`
5. `202612230005_checkout_support.sql`
6. `202612230006_inventory_and_coupons.sql`
7. `202612240001_quotation_workflow.sql`
8. `202612240002_inventory_order_reservations.sql`
9. `202612240003_coupon_checkout_redemption.sql`
10. `202612240004_webhook_retry_safety.sql`
11. `202612240005_customer_activity_crm.sql`
12. `202612240006_enquiry_customer_link.sql`
13. `202612240007_enquiry_rate_limiting.sql` (shared rate-limit RPC for public forms)
14. `202612240008_daily_order_capacity.sql` (atomic daily capacity reservations and cancellation release)

Migration 004 revokes direct authenticated order updates and removes public access to the full `order_settings` row. Guest order creation is server-side only. Do not apply migrations blindly if the project schema differs.

## Edge Functions
- Previously deployed and confirmed by the project owner: `admin-order-transition`, `submit-enquiry`, `track-guest-order`. The latest `submit-enquiry` source now includes stricter CORS, payload validation and rate limiting; redeploy it after applying migration `202612240007_enquiry_rate_limiting.sql`.
- Development code present but not yet deployed: `create-guest-order`, `submit-order-request`, `approve-quotation`.
- `razorpay-webhook` code now verifies HMAC signatures with Web Crypto, claims events safely, retries failed/interrupted processing, and handles captured/failed payments. Deployment and sandbox testing remain held for the final payment stage; refund/dispute handling is still pending.

The guest order function now creates an unpaid order request, snapshots catalogue prices, validates delivery zone/date and item variants, and returns an expiring private tracking token. It does not create a Razorpay order or collect payment. Deploy it only after pulling the latest development branch and reviewing the project configuration.

## Storefront checkout behaviour
- Catalogue data and active product variants are loaded from Supabase, with the original static catalogue as a fallback.
- Customers can add priced variants to a bag, enter delivery details, check PIN-code availability and blackout dates, then submit an order request.
- The server recalculates all prices from the database; client totals are display-only.
- Orders are created with payment status pending. The bakery must review availability and confirm the order and payment separately.
- Items without an active priced variant are directed to the quotation/enquiry path rather than being silently priced.
- No Razorpay checkout is active. No payment is taken by this flow.

## Quotation approval
- Requests from `order.html` are stored in `order_requests`; the customer is not shown an unapproved price.
- Staff prepare a draft in `admin/quotations.html`, generate a PDF and submit it for approval.
- Only `super_admin` or `admin` can approve. Approval is recorded by the secure Edge Function and database RPC.
- After approval, the admin screen opens WhatsApp with the approved summary and a time-limited PDF link. A staff member must review and press Send; nothing is sent automatically.

## Remaining before production
- Apply and verify the quotation migration; deploy and test the quotation and guest-order functions.
- Test the customer-facing order tracking page with valid, expired and invalid tracking tokens.
- Apply and verify migration `202612240008_daily_order_capacity.sql`; test simultaneous checkouts against a one-order daily cap and verify cancellation releases the slot. The checkout Edge Function must be redeployed with the reservation RPC call.
- Apply and test `202612240002_inventory_order_reservations.sql` (stock reservation/release) and `202612240003_coupon_checkout_redemption.sql` (coupon validation/redemption) before enabling those workflows.
- Public enquiry endpoint now includes origin allowlisting, strict input validation, a 12 KB payload limit and a server-side hashed-IP rate limit (5 submissions/hour). Guest checkout and order-request intake also have origin allowlists, payload limits and a shared hashed-IP rate limiter (3 submissions/hour each). Admin order transitions use an origin allowlist and sanitized errors. Apply migration `202612240007_enquiry_rate_limiting.sql` and redeploy the updated functions before relying on these controls; outbound notification provider and consent-aware delivery remain pending.
- Finalize Razorpay order creation, payment verification, webhook idempotency/retries, failure/refund handling and settlement reconciliation.
- Run end-to-end tests for storefront, quotations, admin permissions, delivery, inventory, coupons, tracking, payments and mobile accessibility.
- Merge to `main` and publish only after explicit approval.

## Security rules
- Frontend may contain only the Supabase project URL and publishable key.
- Never put the service-role key, Razorpay secret or webhook secret in frontend files, GitHub commits or chat.
- Guest order creation and tracking use server-side service credentials; all customer-provided prices and totals are ignored.
- Keep private quotation PDFs in the private Storage bucket and issue short-lived signed URLs only after approval.

## Business defaults to confirm
Custom-cake deposit: 50%; minimum lead time: 24 hours; maximum advance booking: 60 days. Confirm these settings and all delivery rules before go-live.
