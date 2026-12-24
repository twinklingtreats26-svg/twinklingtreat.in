// Supabase Edge Function: razorpay-webhook
// Required secrets: RAZORPAY_WEBHOOK_SECRET, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-razorpay-signature, x-razorpay-event-id",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: cors });

function fromHex(value: string): Uint8Array | null {
  if (!/^[0-9a-f]{64}$/i.test(value)) return null;
  return new Uint8Array(value.match(/.{2}/g)!.map(byte => parseInt(byte, 16)));
}

async function verifySignature(secret: string, rawBody: Uint8Array, signature: string) {
  const supplied = fromHex(signature);
  if (!supplied) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"]
  );
  return crypto.subtle.verify(
    "HMAC",
    key,
    supplied,
    rawBody
  );
}

async function refreshOrderPaymentState(db: any, orderId: string) {
  const [{ data: payments, error: paymentError }, { data: order, error: orderError }] =
    await Promise.all([
      db.from("payments").select("status,amount_paise").eq("order_id", orderId),
      db.from("orders").select("total_paise").eq("id", orderId).single()
    ]);
  if (paymentError) throw paymentError;
  if (orderError || !order) throw new Error("Order record not found during payment reconciliation.");

  const rows = payments || [];
  const paidTotal = rows.filter((p: any) => p.status === "paid")
    .reduce((sum: number, p: any) => sum + Number(p.amount_paise), 0);
  const allFailed = rows.length > 0 && rows.every((p: any) => p.status === "failed");
  const paymentStatus = paidTotal >= Number(order.total_paise)
    ? "paid"
    : paidTotal > 0
      ? "partially_paid"
      : allFailed
        ? "failed"
        : "pending";

  const { error } = await db.from("orders").update({
    payment_status: paymentStatus,
    amount_due_paise: Math.max(0, Number(order.total_paise) - paidTotal),
    updated_at: new Date().toISOString()
  }).eq("id", orderId);
  if (error) throw error;
}

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  let db: any = null;
  let eventId = "";
  try {
    const rawBytes = new Uint8Array(await req.arrayBuffer());
    const rawBody = new TextDecoder().decode(rawBytes);
    const signature = req.headers.get("x-razorpay-signature") || "";
    const secret = Deno.env.get("RAZORPAY_WEBHOOK_SECRET");
    if (!secret) throw new Error("Webhook secret is not configured.");
    if (!await verifySignature(secret, rawBytes, signature)) {
      return json({ error: "Invalid webhook signature." }, 401);
    }

    const event = JSON.parse(rawBody);
    eventId = String(req.headers.get("x-razorpay-event-id") || "");
    if (!eventId || eventId.length > 200) throw new Error("Missing or invalid event identifier.");

    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) throw new Error("Webhook database connection is not configured.");
    db = createClient(url, serviceKey);

    const now = new Date();
    const nowIso = now.toISOString();
    const staleBefore = new Date(now.getTime() - 5 * 60 * 1000).toISOString();
    const { error: insertError } = await db.from("payment_webhook_events").insert({
      provider_event_id: eventId,
      event_type: String(event.event || "unknown"),
      payload: event,
      processing_started_at: nowIso
    });

    if (insertError) {
      if (insertError.code !== "23505") throw insertError;

      const { data: existing, error: lookupError } = await db.from("payment_webhook_events")
        .select("id,processed_at").eq("provider_event_id", eventId).maybeSingle();
      if (lookupError) throw lookupError;
      if (!existing) throw new Error("Unable to retrieve the existing webhook event.");
      if (existing.processed_at) return json({ ok: true, duplicate: true });

      // Claim a failed or abandoned event. A live concurrent attempt keeps its
      // claim for five minutes; retries after an error can claim immediately.
      const { data: claimed, error: claimError } = await db.from("payment_webhook_events")
        .update({ processing_started_at: nowIso, processing_error: null, payload: event })
        .eq("id", existing.id)
        .is("processed_at", null)
        .or("processing_started_at.is.null,processing_started_at.lt." + staleBefore)
        .select("id").maybeSingle();
      if (claimError) throw claimError;
      if (!claimed) return json({ error: "This event is already being processed; please retry shortly." }, 503);
    }

    const entity = event.payload?.payment?.entity;
    if (event.event === "payment.captured" || event.event === "payment.failed") {
      const providerOrderId = String(entity?.order_id || "");
      const providerPaymentId = String(entity?.id || "");
      if (!providerOrderId || !providerPaymentId) {
        throw new Error("Payment event is missing its provider identifiers.");
      }
      if (entity.currency && entity.currency !== "INR") {
        throw new Error("Payment currency does not match the configured currency.");
      }

      const { data: payment, error: paymentLookupError } = await db.from("payments")
        .select("id,order_id,amount_paise,provider_payment_id,status")
        .eq("provider_order_id", providerOrderId).maybeSingle();
      if (paymentLookupError) throw paymentLookupError;
      if (!payment) throw new Error("Payment order is not registered yet; retry processing later.");

      if (event.event === "payment.captured") {
        if (Number(entity.amount) !== Number(payment.amount_paise)) {
          throw new Error("Captured payment amount does not match the recorded amount.");
        }
        if (payment.provider_payment_id && payment.provider_payment_id !== providerPaymentId) {
          throw new Error("A different provider payment is already linked to this payment order.");
        }
        const { error: updateError } = await db.from("payments").update({
          provider_payment_id: providerPaymentId,
          status: "paid",
          verified_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        }).eq("id", payment.id);
        if (updateError) throw updateError;
      } else if (payment.status !== "paid") {
        const { error: updateError } = await db.from("payments").update({
          status: "failed",
          updated_at: new Date().toISOString()
        }).eq("id", payment.id);
        if (updateError) throw updateError;
      }

      await refreshOrderPaymentState(db, payment.order_id);
    }

    const { error: completeError } = await db.from("payment_webhook_events").update({
      processed_at: new Date().toISOString(),
      processing_started_at: null,
      processing_error: null
    }).eq("provider_event_id", eventId);
    if (completeError) throw completeError;

    return json({ ok: true });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    if (db && eventId) {
      await db.from("payment_webhook_events").update({
        processing_error: errorMessage.slice(0, 2000),
        processing_started_at: null
      }).eq("provider_event_id", eventId).is("processed_at", null);
    }
    console.error("Razorpay webhook processing failed:", error);
    return json({ error: "Webhook processing failed; the event is recorded for retry." }, 500);
  }
});
