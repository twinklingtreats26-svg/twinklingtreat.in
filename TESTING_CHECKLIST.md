# Twinkling Treats — pre-release test checklist

Run this against the linked Supabase project and the development branch only. Do not merge to `main` or publish the new storefront/admin workflows until the owner explicitly approves.

## 1. Prepare the test environment

- [ ] Pull the latest `implementation/supabase-foundation` branch.
- [ ] Confirm the Supabase project ref is `nbpkaognxmrvxkgobngn`.
- [ ] Confirm migrations 001–006 are already applied. If only those six are applied, apply the remaining eight migrations below in order.
- [ ] Apply the remaining migrations:
  - [ ] `202612240001_quotation_workflow.sql`
  - [ ] `202612240002_inventory_order_reservations.sql`
  - [ ] `202612240003_coupon_checkout_redemption.sql`
  - [ ] `202612240004_webhook_retry_safety.sql`
  - [ ] `202612240005_customer_activity_crm.sql`
  - [ ] `202612240006_enquiry_customer_link.sql`
  - [ ] `202612240007_enquiry_rate_limiting.sql`
  - [ ] `202612240008_daily_order_capacity.sql`
- [ ] Verify the first admin user has the intended `super_admin` role.
- [ ] Verify the `quotation-pdfs` Storage bucket is private.
- [ ] Deploy/redeploy the non-payment Edge Functions from the repo root:
  - [ ] `admin-order-transition`
  - [ ] `submit-enquiry`
  - [ ] `track-guest-order`
  - [ ] `create-guest-order`
  - [ ] `submit-order-request`
  - [ ] `approve-quotation`
- [ ] Keep `razorpay-webhook` and payment activation disabled until Razorpay sandbox credentials and webhook configuration are deliberately added in Supabase secrets.

> Never put service-role, Razorpay secret, or webhook secret values in frontend files, GitHub, or chat.

## 2. Storefront and catalogue

- [ ] Load the storefront with Supabase available; confirm active products/categories appear.
- [ ] Load with the catalogue unavailable; confirm the static fallback still works.
- [ ] Open a product, select each variant, and verify the displayed price.
- [ ] Add multiple variants and quantities to the bag; verify totals and removal/update actions.
- [ ] Verify product images and mobile layout.

## 3. Enquiries and CRM

- [ ] Submit a general enquiry and a custom-cake enquiry.
- [ ] Confirm each appears in the admin Enquiries list.
- [ ] Confirm invalid phone/email and oversized payloads are rejected.
- [ ] Link an enquiry to an existing customer by phone.
- [ ] Link an enquiry for a new phone and confirm a customer record is created without marketing consent.
- [ ] Add a customer interaction and a follow-up; verify upcoming and overdue follow-ups.
- [ ] Confirm order managers can work enquiries but cannot access administrator-only settings.
- [ ] Verify the public rate limit rejects excess submissions without exposing internal errors.

## 4. Quotations

- [ ] Submit an order request using `order.html`; confirm no unapproved price is sent to the customer.
- [ ] Confirm the request appears in Admin → Quotations.
- [ ] Prepare a draft, line item, customisation/delivery/discount/tax and advance amount.
- [ ] Generate and upload the PDF to private Storage.
- [ ] Confirm an order manager cannot approve.
- [ ] Confirm an administrator can approve only a valid draft with a stored PDF and matching totals.
- [ ] Confirm approval is audited and creates a time-limited signed PDF URL.
- [ ] Confirm WhatsApp opens with the approved quotation; staff must manually review and press Send.
- [ ] Confirm no customer message is sent automatically.

## 5. Delivery dates and daily capacity

- [ ] Configure a delivery zone and fee; test an active and inactive PIN.
- [ ] Add a blackout date and confirm checkout rejects it.
- [ ] Verify minimum lead time and maximum advance booking.
- [ ] Set Maximum orders per day to 0 and confirm no daily cap is applied.
- [ ] Set the cap to 1. Submit one guest checkout order and confirm it reserves the date.
- [ ] Attempt a second order for the same date; expect HTTP 409 and a customer-friendly fully-booked message.
- [ ] Attempt two checkouts concurrently against a cap of 1; only one may reserve the date.
- [ ] Cancel the reserved order in Admin; confirm another checkout can reserve that date.
- [ ] Confirm quotation requests do not consume a guest-order slot.

## 6. Guest orders, tracking and inventory

- [ ] Submit a valid priced-variant order; verify server-calculated price, delivery fee, order number and tracking token.
- [ ] Tamper with client price/total values; confirm the server ignores them.
- [ ] Confirm a failed item/coupon write removes the incomplete order and its capacity reservation.
- [ ] Open tracking with a valid token; confirm only the matching order summary is shown.
- [ ] Test invalid, malformed and expired tracking tokens.
- [ ] Enable inventory tracking for a variant and set a known stock quantity.
- [ ] Confirm an order; verify stock is deducted exactly once.
- [ ] Attempt confirmation with insufficient stock; verify the order transition fails and no partial stock movement remains.
- [ ] Cancel a confirmed/preparing order; verify reserved stock is restored exactly once.
- [ ] Confirm cancelled orders cannot be reopened through an invalid status transition.

## 7. Coupons and admin permissions

- [ ] Test a valid coupon and verify the server-calculated discount.
- [ ] Test expired, inactive, minimum-spend, total-use and per-customer limits.
- [ ] Test two concurrent redemptions at the usage limit; the limit must not be exceeded.
- [ ] Verify product, category, inventory, coupon, customer and delivery edits are restricted by role.
- [ ] Verify order status changes go through the Edge Function and are written to history/audit logs.
- [ ] Verify unauthenticated users cannot read customer, order, payment, quotation or private PDF records.

## 8. Payments — intentionally not active yet

- [ ] Do not accept live payments during this test pass.
- [ ] Before payment testing, add Razorpay sandbox credentials as Supabase Edge Function secrets, implement/verify server-side Razorpay order creation and signature verification, deploy the webhook, and test captured, failed, duplicate, retry, refund and settlement scenarios.
- [ ] Do not switch to live Razorpay keys until sandbox tests and a separate production approval are complete.

## 9. Final sign-off

- [ ] Desktop and mobile browser checks complete.
- [ ] Admin and guest flows pass.
- [ ] No browser console errors or failed network requests remain.
- [ ] Supabase logs show no unexpected function/database errors.
- [ ] Backups and rollback plan reviewed.
- [ ] Owner explicitly approves merging to `main` and publishing.
