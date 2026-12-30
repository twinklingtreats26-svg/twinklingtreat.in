// Public customer order-request intake. Does not calculate or promise a price.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
async function sha256(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, "0")).join("");
}

const allowedOrigins = new Set([
  "https://twinklingtreats26-svg.github.io",
  "http://127.0.0.1:5500",
  "http://localhost:5500"
]);
Deno.serve(async req => {
  const origin = req.headers.get("origin") || "";
  if (!allowedOrigins.has(origin)) return new Response("Origin not allowed", { status: 403 });
  const headers = {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin"
  };
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return Response.json({ error: "Method not allowed." }, { status: 405, headers });
  try{
    const contentLength=Number(req.headers.get("content-length")||"0");
    if(contentLength>12000)return Response.json({error:"Order request is too large."},{status:413,headers});
    let b:Record<string,unknown>;
    try{b=await req.json();}catch{return Response.json({error:"Please submit a valid order request."},{status:400,headers});}
    if(!b||typeof b!=="object"||Array.isArray(b))return Response.json({error:"Please submit a valid order request."},{status:400,headers});
    const name=String(b.name||"").trim(),phone=String(b.phone||"").trim(),category=String(b.type||"").trim();
    const date=String(b.date||"");
    const email = String(b.email || "").trim();
    const product = String(b.product || "").trim();
    const size = String(b.size || "").trim();
    const custom = String(b.custom || "").trim();
    const landmark = String(b.landmark || "").trim();
    const address = String(b.address || "").trim();
    const note = String(b.note || "").trim();
    if (name.length < 2 || name.length > 120 || !/^[+]?[0-9 ()-]{8,20}$/.test(phone)
      || category.length < 2 || category.length > 100
      || product.length > 160 || size.length > 100 || custom.length > 2000
      || landmark.length > 160 || address.length > 1000 || note.length > 2000) {
      throw new Error("Please check your name, phone and order details.");
    }
    if (email && (email.length > 254 || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email))) {
      throw new Error("Please enter a valid email address.");
    }
    const parsedDate=new Date(date+"T00:00:00Z"),todayIndia=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata"}).format(new Date());
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(parsedDate.getTime())||parsedDate.toISOString().slice(0,10)!==date||date<todayIndia)throw new Error("Please choose a valid date that is today or later.");
    const qty=Number(b.quantity||1);if(!Number.isInteger(qty)||qty<1||qty>100)throw new Error("Quantity must be between 1 and 100.");
    const method=String(b.method||"");if(!["Delivery","Pickup (subject to confirmation)"].includes(method))throw new Error("Please select delivery or pickup.");
    const pin=String(b.pin||"").trim();if(pin&& !/^[1-9][0-9]{5}$/.test(pin))throw new Error("Please enter a valid 6-digit PIN code.");
    const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const rawIp=(req.headers.get("x-forwarded-for")||"").split(",")[0].trim()||(req.headers.get("x-real-ip")||"").trim();
    if(!rawIp)return Response.json({error:"Unable to validate request source. Please try again later."},{status:503,headers});
    const limited=await db.rpc("consume_enquiry_rate_limit",{p_fingerprint_hash:await sha256("order-request:"+rawIp),p_limit:3,p_window_seconds:3600});
    if(limited.error)throw new Error("Unable to validate this order request.");
    if(limited.data!==true)return Response.json({error:"Too many order requests from this connection. Please try again later."},{status:429,headers});
    const {data,error}=await db.from("order_requests").insert({
      customer_name: name, customer_phone: phone, customer_email: email || null,
      category, product_name: product || null, size_label: size || null,
      quantity: qty, personalisation: custom || null, requested_date: date,
      fulfilment_method: method, pin_code: pin || null, landmark: landmark || null,
      delivery_address: address || null, customer_note: note || null
    }).select("id,request_number").single();
    if (error || !data) throw new Error("Unable to save your request. Please try again.");
    return Response.json({ ok: true, request_id: data.id, request_number: data.request_number }, { headers });
  } catch (e) {
    console.error("submit-order-request failed", e);
    const message = e instanceof Error ? e.message : "Unable to submit request. Please try again.";
    const isValidation = [
      "Please check your name, phone and order details.",
      "Please enter a valid email address.",
      "Please choose a valid date that is today or later.",
      "Quantity must be between 1 and 100.",
      "Please select delivery or pickup.",
      "Please enter a valid 6-digit PIN code."
    ].includes(message);
    return Response.json({ error: isValidation ? message : "Unable to submit your request right now. Please try again." },
      { status: isValidation ? 400 : 500, headers });
  }
});
