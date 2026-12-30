// Supabase Edge Function: submit-enquiry
// Required secrets: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const allowedOrigins = new Set([
  "https://twinklingtreats26-svg.github.io",
  "https://twinklingtreat26-svg.github.io",
  "http://localhost:5500",
  "http://127.0.0.1:5500"
]);
const headersFor = (origin: string) => ({
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin"
});
const json = (body: unknown, status: number, headers: Record<string, string>) =>
  new Response(JSON.stringify(body), { status, headers: { ...headers, "Content-Type": "application/json" } });

async function sha256(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async req => {
  const origin = req.headers.get("origin") || "";
  if (!allowedOrigins.has(origin)) return new Response("Origin not allowed", { status: 403 });
  const cors = headersFor(origin);
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, cors);

  try {
    const rawIp = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim()
      || (req.headers.get("x-real-ip") || "").trim();
    if (!rawIp) return json({ error: "Unable to validate request source. Please try again later." }, 503, cors);

    const contentLength = Number(req.headers.get("content-length") || "0");
    if (contentLength > 12000) return json({ error: "Enquiry is too large." }, 413, cors);
    let body: Record<string, unknown>;
    try { body = await req.json(); } catch { return json({ error: "Please submit a valid enquiry form." }, 400, cors); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Please submit a valid enquiry form." }, 400, cors);
    const name = String(body.name || "").trim();
    const phone = String(body.phone || "").trim();
    const details = String(body.details || "").trim();
    const type = String(body.enquiry_type || "general");
    const email = body.email ? String(body.email).trim() : null;
    const occasion = body.occasion ? String(body.occasion).trim() : null;
    const preferredDate = body.preferred_date ? String(body.preferred_date) : null;
    if (name.length < 2 || name.length > 120 || phone.length < 8 || phone.length > 20
      || details.length < 5 || details.length > 4000
      || !["general", "custom_cake", "collaboration"].includes(type)
      || (email !== null && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))
      || (occasion !== null && occasion.length > 120)
      || (preferredDate !== null && (!/^\d{4}-\d{2}-\d{2}$/.test(preferredDate)
        || Number.isNaN(Date.parse(preferredDate + "T00:00:00Z"))))
      || (body.consent_to_contact !== undefined && typeof body.consent_to_contact !== "boolean")) {
      return json({ error: "Please check the enquiry details." }, 400, cors);
    }

    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) throw new Error("Server configuration is incomplete.");
    const db = createClient(url, serviceKey);
    const fingerprint = await sha256(rawIp);
    const limited = await db.rpc("consume_enquiry_rate_limit", {
      p_fingerprint_hash: fingerprint, p_limit: 5, p_window_seconds: 3600
    });
    if (limited.error) throw limited.error;
    if (limited.data !== true) return json({ error: "Too many enquiries from this connection. Please try again later." }, 429, cors);

    const { data, error } = await db.from("customer_enquiries").insert({
      customer_name: name, phone, email, enquiry_type: type, occasion,
      preferred_date: preferredDate, details,
      consent_to_contact: body.consent_to_contact !== false
    }).select("id,created_at").single();
    if (error) throw error;
    return json({ ok: true, enquiry_id: data.id }, 200, cors);
  } catch (error) {
    console.error("submit-enquiry failed", error);
    return json({ error: "Unable to submit your enquiry right now. Please try again." }, 500, cors);
  }
});
