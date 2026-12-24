# Twinkling Treats — implementation workspace

This branch is isolated from `main`; it is not published until a separately approved merge/deployment.

## Development assets
- Catalogue, roles, customers, orders, payment ledger, delivery zones, blackout dates and audit schema.
- Admin sign-in and catalogue editor for products, categories, variants and product photographs.
- Staff CRM screens for enquiry triage (status and internal notes) and customer directory (search, consent visibility and order counts).
- Delivery administration for PIN-code zones, fees, activation, blackout dates, and administrator-only booking lead/deposit/advance settings.\n- Inventory tracking by product variant with low-stock thresholds, stock adjustment RPC and immutable movement history.\n- Coupon administration with percentage/fixed discounts, minimum order, maximum discount, usage limits and validity windows; checkout redemption is not yet enabled.\n- Payments and reports screen with payment ledger, date-filtered order/payment summaries, outstanding balance and admin-only Razorpay webhook event log.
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
5. `202612230005_checkout_support.sql`\n6. `202612230006_inventory_and_coupons.sql`

Migration 004 revokes direct authenticated order updates and removes public access to the full order_settings row. Do not apply blindly if schema differs. No migration was run by this repository change.

## Edge Functions and secrets
Deploy `admin-order-transition`, `submit-enquiry`, and `razorpay-webhook`.
Configure secrets only in Supabase Edge Function secrets: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `RAZORPAY_WEBHOOK_SECRET`.
Never place service-role or Razorpay secrets in frontend code, GitHub or chat. Configure Razorpay webhook URL to the deployed `razorpay-webhook` function and subscribe to `payment.captured`.

## Not yet production-complete
- Guest checkout and Razorpay order creation are not implemented; do not enable paid checkout yet.
- Public storefront still uses its existing static catalogue and WhatsApp enquiry bag; database catalogue sync and checkout UI integration remain.
- CRM screens are an initial read/triage layer; customer segmentation, interaction timeline, exports and assignment workflow remain.
- Delivery-zone and booking settings UI is now present; it still requires end-to-end permission and validation testing. Inventory and coupon administration screens and a read-only payments/reporting screen are now present. Coupon validation/redemption in checkout, automatic stock deduction/reservation, settlement reconciliation against Razorpay/bank statements, failure/refund webhook processing, notifications and final accessibility/regression tests remain.
- Razorpay webhook needs sandbox verification, failure/refund events and reconciliation testing.
- Admin order status UI calls the secure Edge Function; deploy it and apply migration 004 before using status changes.
- Test migrations/functions in a disposable environment before production.

## Current business assumptions
INR (integer paise), Asia/Kolkata, guest checkout, custom cake deposit default 50%, 24-hour minimum lead, 60-day advance booking. Confirm all business rules before checkout.


## Additional checkout foundation (development only)
Migration 005 adds tracking-token expiry and checkout indexes. Edge Functions:
- `create-guest-order`: validates guest details, active PIN zone, blackout dates, active variant IDs and database prices; creates price snapshots, a random tracking token hash and a Razorpay order.
- `track-guest-order`: returns limited order information when the unguessable tracking token is supplied.

The checkout date validation uses Asia/Kolkata calendar dates. The current function is still a development baseline: it needs transaction/rollback handling for partial failures, rate limiting/abuse controls, robust phone normalization, delivery capacity enforcement, custom-cake deposit/balance flow, and full Razorpay checkout callback verification. Do not expose the endpoint on the live site yet.

## Integration status
The existing homepage script remains the original static/WhatsApp storefront. It has not yet been connected to the new catalogue or guest checkout APIs. The admin dashboard has product/category management and order list/status function call. Separate Enquiries and Customers screens provide initial staff CRM workflows. The Delivery screen manages PIN zones, blackout dates and booking settings; payment settlement reconciliation remains. Inventory, coupon administration and read-only payment reporting are now scaffolded; coupon checkout enforcement and automatic stock deduction are pending. The webhook handles captured payments only; failure, refund, dispute and reconciliation flows remain.


## Administrator-approved quotation workflow (development branch)
- Customer requests submitted through `order.html` are stored in `order_requests`; the form does not calculate or send a customer price.
- Staff prepare a draft quotation in `admin/quotations.html`, set item price, customisation, delivery, discount, tax, advance percentage and validity, then generate a PDF.
- The PDF is uploaded to the private `quotation-pdfs` Storage bucket. Only `super_admin` or `admin` can approve; approval is performed by `approve-quotation` and the `admin_approve_quotation` database RPC atomically records approval and audit history.
- After approval, the admin screen opens WhatsApp addressed to the customer with the approved quotation summary and a seven-day signed PDF link. A staff member must review and press Send in WhatsApp; nothing is sent automatically.
- Apply `202612240001_quotation_workflow.sql` after migrations 001-006. Deploy `submit-order-request` and `approve-quotation`. The first has `verify_jwt = false`; the second requires a valid admin session.
- No customer-facing quotation is sent before explicit admin approval. The customer request is not an order confirmation, and no payment is collected by this workflow.
- The current quotation editor supports one requested product line plus separate customisation, delivery, discount and tax adjustments. Multi-item baskets, customer accept/decline portal, automated expiry, email delivery, rate limiting and final end-to-end testing remain future enhancements.
