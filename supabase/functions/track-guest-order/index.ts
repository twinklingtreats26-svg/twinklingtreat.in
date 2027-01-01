// Public guest order tracking. The token is high entropy and only its hash is stored.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const allowedOrigins = new Set(["https://twinklingtreats26-svg.github.io","https://twinklingtreat26-svg.github.io","http://localhost:5500","http://127.0.0.1:5500"]);
const sha256 = async (value: string) => {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map(x => x.toString(16).padStart(2, "0")).join("");
};
Deno.serve(async req => {
  const origin = req.headers.get("origin") || "";
  if (!allowedOrigins.has(origin)) return new Response("Origin not allowed", { status: 403 });
  const headers = {"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"};
  const reply = (body: unknown, status = 200) => Response.json(body, { status, headers });
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);
  try {
    const length = Number(req.headers.get("content-length") || "0");
    if (length > 2000) return reply({ error: "Invalid tracking request." }, 413);
    let body: Record<string, unknown>;
    try { body = await req.json(); } catch { return reply({ error: "Invalid tracking request." }, 400); }
    const token = String(body?.tracking_token || "");
    if (token.length < 60 || token.length > 100 || !/^[a-f0-9-]+\.[a-f0-9-]+$/i.test(token)) {
      return reply({ error: "Order not found or tracking link expired." }, 404);
    }
    const url = Deno.env.get("SUPABASE_URL"), key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !key) throw new Error("Tracking service unavailable.");
    const db = createClient(url, key);
    const hash = await sha256(token);
    const { data, error } = await db.from("orders")
      .select("order_number,order_status,payment_status,delivery_date,delivery_window,total_paise,amount_due_paise,created_at,order_items(product_name_snapshot,variant_label_snapshot,quantity)")
      .eq("tracking_token_hash", hash)
      .gt("tracking_token_expires_at", new Date().toISOString())
      .maybeSingle();
    if (error || !data) return reply({ error: "Order not found or tracking link expired." }, 404);
    return reply({ ok: true, order: data });
  } catch (error) {
    console.error("track-guest-order failed", error);
    return reply({ error: "Unable to retrieve this order right now." }, 500);
  }
});
