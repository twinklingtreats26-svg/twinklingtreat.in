// Supabase Edge Function: create-guest-order
// Guest checkout creates an unpaid order request. Razorpay is intentionally
// separate and will be enabled only after the final payment configuration.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const allowedOrigins = new Set(["https://twinklingtreats26-svg.github.io","https://twinklingtreat26-svg.github.io","http://localhost:5500","http://127.0.0.1:5500"]);
const corsFor = (origin: string) => ({
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin"
});
const sha256 = async (value: string) => {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map(x => x.toString(16).padStart(2, "0")).join("");
};

Deno.serve(async req => {
  const origin = req.headers.get("origin") || "";
  if (!allowedOrigins.has(origin)) return new Response("Origin not allowed", { status: 403 });
  const cors = corsFor(origin);
  const json = (body: unknown, status = 200) => Response.json(body, { status, headers: cors });
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  let createdOrderId: string | null = null;
  let couponFailure = false;
  let capacityFailure = false;
  try {
    const contentLength = Number(req.headers.get("content-length") || "0");
    if (contentLength > 16000) return json({ error: "Order request is too large." }, 413);
    let body: Record<string, unknown>;
    try { body = await req.json(); } catch { return json({ error: "Please submit a valid order form." }, 400); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Please submit a valid order form." }, 400);
    const name = String(body.name || "").trim();
    const phone = String(body.phone || "").trim();
    const email = String(body.email || "").trim();
    const pin = String(body.pin_code || "").trim();
    const address = String(body.address || "").trim();
    const landmark = String(body.landmark || "").trim();
    const customerNote = String(body.customer_note || "").trim();
    const couponCode = String(body.coupon_code || "").trim().toUpperCase();
    const date = String(body.delivery_date || "");
    const items = Array.isArray(body.items) ? body.items : [];

    if (name.length < 2 || name.length > 120 ||
        !/^[+]?[0-9 ()-]{8,20}$/.test(phone) ||
        !/^[1-9][0-9]{5}$/.test(pin) ||
        address.length < 8 || address.length > 500 ||
        landmark.length > 160 || customerNote.length > 1000 ||
        (couponCode && !/^[A-Z0-9_-]{3,40}$/.test(couponCode)) ||
        items.length < 1 || items.length > 30) {
      return json({ error: "Please check your contact, delivery and cart details." }, 400);
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return json({ error: "Please enter a valid email address." }, 400);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return json({ error: "Please choose a valid delivery date." }, 400);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceKey) throw new Error("Order service is not configured.");
    const db = createClient(supabaseUrl, serviceKey);
    const rawIp = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim()
      || (req.headers.get("x-real-ip") || "").trim();
    if (!rawIp) return json({ error: "Unable to validate request source. Please try again later." }, 503);
    const limit = await db.rpc("consume_enquiry_rate_limit", {
      p_fingerprint_hash: await sha256("guest-order:" + rawIp), p_limit: 3, p_window_seconds: 3600
    });
    if (limit.error) throw new Error("Unable to validate this order request.");
    if (limit.data !== true) return json({ error: "Too many order requests from this connection. Please try again later." }, 429);

    const [{ data: zone, error: zoneError }, { data: settings, error: settingsError }] =
      await Promise.all([
        db.from("delivery_zones").select("id,delivery_fee_paise")
          .eq("pin_code", pin).eq("active", true).maybeSingle(),
        db.from("order_settings").select("minimum_lead_hours,max_days_in_advance")
          .eq("id", 1).single()
      ]);
    if (zoneError || settingsError) throw new Error("Unable to validate delivery settings.");
    if (!zone) return json({ error: "Delivery is not currently available for this PIN code." }, 400);

    // Compare calendar dates as UTC date-only values. This avoids timezone-offset
    // errors when a local delivery date is parsed as midnight in Asia/Kolkata.
    const requestedDay = Date.parse(date + "T00:00:00Z");
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit"
    }).formatToParts(new Date());
    const today = parts.find(x => x.type === "year")!.value + "-" +
      parts.find(x => x.type === "month")!.value + "-" +
      parts.find(x => x.type === "day")!.value;
    const todayDay = Date.parse(today + "T00:00:00Z");
    const minDays = Math.ceil(Number(settings.minimum_lead_hours) / 24);
    const maxDays = Number(settings.max_days_in_advance);
    if (!Number.isFinite(requestedDay) || new Date(requestedDay).toISOString().slice(0, 10) !== date ||
        requestedDay < todayDay + minDays * 86400000 ||
        requestedDay > todayDay + maxDays * 86400000) {
      return json({ error: "The selected date is outside the current booking window." }, 400);
    }

    const { data: blackout, error: blackoutError } = await db
      .from("delivery_blackout_dates").select("delivery_date")
      .eq("delivery_date", date).eq("active", true).maybeSingle();
    if (blackoutError) throw new Error("Unable to validate the selected date.");
    if (blackout) return json({ error: "This date is unavailable for delivery." }, 400);

    const variantIds = [...new Set(items.map((item: any) => String(item.variant_id || "")))];
    if (variantIds.length !== items.length || variantIds.some(id => !id)) {
      return json({ error: "Every item must have a selectable size and price." }, 400);
    }
    const { data: variants, error: variantError } = await db.from("product_variants")
      .select("id,label,price_paise,product_id,products!inner(id,name,active)")
      .in("id", variantIds).eq("active", true).eq("products.active", true);
    if (variantError || !variants || variants.length !== variantIds.length) {
      return json({ error: "One or more products are no longer available. Please refresh your bag." }, 400);
    }

    const byId = new Map(variants.map((variant: any) => [variant.id, variant]));
    let subtotal = 0;
    const itemSnapshots = [];
    for (const item of items) {
      const variant: any = byId.get(String(item.variant_id));
      const quantity = Number(item.quantity);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
        return json({ error: "Each item quantity must be between 1 and 20." }, 400);
      }
      const lineTotal = Number(variant.price_paise) * quantity;
      if (!Number.isSafeInteger(lineTotal) || lineTotal <= 0 || lineTotal > 50000000) {
        return json({ error: "An item price is invalid. Please contact the bakery." }, 400);
      }
      subtotal += lineTotal;
      itemSnapshots.push({
        product_id: variant.product_id,
        variant_id: variant.id,
        product_name_snapshot: variant.products.name,
        variant_label_snapshot: variant.label,
        unit_price_paise: variant.price_paise,
        quantity,
        line_total_paise: lineTotal
      });
    }

    const deliveryFee = Number(zone.delivery_fee_paise);
    const total = subtotal + deliveryFee;
    if (!Number.isSafeInteger(total) || total <= 0 || total > 50000000) {
      return json({ error: "The order total is outside the allowed range." }, 400);
    }

    const phoneDigits = phone.replace(/\D/g, "");
    const normalizedPhone = phone.startsWith("+")
      ? "+" + phoneDigits
      : phoneDigits.length === 10
        ? "+91" + phoneDigits
        : phoneDigits.length === 12 && phoneDigits.startsWith("91")
          ? "+" + phoneDigits
          : "";
    if (!/^\+[1-9][0-9]{7,14}$/.test(normalizedPhone)) {
      return json({ error: "Please enter a valid mobile number with country code if needed." }, 400);
    }
    // Do not let an unauthenticated guest overwrite an existing CRM profile
    // merely by entering somebody else's phone number.
    const { data: existingCustomer, error: lookupError } = await db.from("customers")
      .select("id").eq("phone_e164", normalizedPhone).maybeSingle();
    if (lookupError) throw new Error("Unable to look up customer details.");
    let customerId = existingCustomer?.id || null;
    if (!customerId) {
      const { data: insertedCustomer, error: insertCustomerError } = await db.from("customers")
        .insert({ full_name: name, phone_e164: normalizedPhone, email: email || null })
        .select("id").single();
      if (insertCustomerError?.code === "23505") {
        const { data: racedCustomer, error: racedLookupError } = await db.from("customers")
          .select("id").eq("phone_e164", normalizedPhone).maybeSingle();
        if (racedLookupError || !racedCustomer) throw new Error("Unable to save customer details.");
        customerId = racedCustomer.id;
      } else if (insertCustomerError || !insertedCustomer) {
        throw new Error("Unable to save customer details.");
      } else {
        customerId = insertedCustomer.id;
      }
    }

    const trackingToken = crypto.randomUUID() + "." + crypto.randomUUID();
    const trackingHash = await sha256(trackingToken);
    const { data: order, error: orderError } = await db.from("orders").insert({
      customer_id: customerId,
      customer_name_snapshot: name,
      customer_phone_snapshot: normalizedPhone,
      customer_email_snapshot: email || null,
      delivery_zone_id: zone.id,
      delivery_pin_code: pin,
      delivery_address: address,
      delivery_landmark: landmark || null,
      delivery_date: date,
      customer_note: customerNote || null,
      subtotal_paise: subtotal,
      discount_paise: 0,
      delivery_fee_paise: deliveryFee,
      total_paise: total,
      amount_due_paise: total,
      tracking_token_hash: trackingHash,
      tracking_token_expires_at: new Date(Date.now() + 90 * 86400000).toISOString()
    }).select("id,order_number").single();
    if (orderError || !order) throw new Error("Unable to create the order. Please try again.");
    createdOrderId = order.id;

    const { data: capacityReserved, error: capacityError } = await db.rpc("reserve_order_date_capacity", {
      p_order_id: order.id
    });
    if (capacityError) throw new Error("Unable to reserve the selected delivery date.");
    if (capacityReserved !== true) {
      capacityFailure = true;
      throw new Error("The selected delivery date is fully booked.");
    }

    const { error: itemsError } = await db.from("order_items")
      .insert(itemSnapshots.map(item => ({ ...item, order_id: order.id })));
    if (itemsError) throw new Error("Unable to save the order items.");

    const { error: historyError } = await db.from("order_status_history").insert({
      order_id: order.id,
      new_status: "new",
      note: "Guest checkout order request created; payment pending."
    });
    if (historyError) throw new Error("Unable to complete the order record.");

    let finalTotal = total;
    let discountPaise = 0;
    if (couponCode) {
      const { data: couponResult, error: couponError } = await db.rpc("apply_coupon_to_order", {
        p_order_id: order.id,
        p_code: couponCode
      });
      if (couponError) { couponFailure = true; throw new Error("Coupon could not be applied."); }
      const applied = Array.isArray(couponResult) ? couponResult[0] : couponResult;
      if (!applied) { couponFailure = true; throw new Error("Coupon could not be applied."); }
      discountPaise = Number(applied.discount_paise) || 0;
      finalTotal = Number(applied.total_paise) || total;
    }

    return json({
      ok: true,
      order_number: order.order_number,
      tracking_token: trackingToken,
      subtotal_paise: subtotal,
      discount_paise: discountPaise,
      delivery_fee_paise: deliveryFee,
      total_paise: finalTotal,
      payment_status: "pending",
      message: "Your order request has been received. The bakery will confirm availability and payment."
    });
  } catch (error) {
    if (createdOrderId) {
      const db = createClient(
        Deno.env.get("SUPABASE_URL")!,
        Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
      );
      await db.from("orders").delete().eq("id", createdOrderId);
    }
    console.error("create-guest-order failed:", error);
    return json({ error: capacityFailure ? "Sorry, this delivery date has reached its order limit. Please choose another date." : couponFailure ? "That coupon could not be applied. Please check the code, validity and usage limits." : "We couldn't complete your order request. Please try again or contact the bakery." }, capacityFailure ? 409 : couponFailure ? 400 : 500);
  }
});
