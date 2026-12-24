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
  const origin=req.headers.get("origin")||"";
  const corsOrigin=allowedOrigins.has(origin)?origin:"https://twinklingtreats26-svg.github.io";
  const headers={"Access-Control-Allow-Origin":corsOrigin,"Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"};
  if(req.method==="OPTIONS")return new Response("ok",{headers});
  if(req.method!=="POST")return Response.json({error:"Method not allowed"},{status:405,headers});
  try{
    const contentLength=Number(req.headers.get("content-length")||"0");
    if(contentLength>12000)return Response.json({error:"Order request is too large."},{status:413,headers});
    let b:Record<string,unknown>;
    try{b=await req.json();}catch{return Response.json({error:"Please submit a valid order request."},{status:400,headers});}
    if(!b||typeof b!=="object"||Array.isArray(b))return Response.json({error:"Please submit a valid order request."},{status:400,headers});
    const name=String(b.name||"").trim(),phone=String(b.phone||"").trim(),category=String(b.type||"").trim();
    const date=String(b.date||"");
    if(name.length<2||name.length>120||phone.length<8||phone.length>20||category.length<2||category.length>100)throw new Error("Please check your name, phone and order category.");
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
      customer_name:name,customer_phone:phone,customer_email:String(b.email||"").trim()||null,
      category,product_name:String(b.product||"").trim()||null,size_label:String(b.size||"").trim()||null,
      quantity:qty,personalisation:String(b.custom||"").trim()||null,requested_date:date,
      fulfilment_method:method,pin_code:pin||null,landmark:String(b.landmark||"").trim()||null,
      delivery_address:String(b.address||"").trim()||null,customer_note:String(b.note||"").trim()||null
    }).select("id,request_number").single();
    if(error)throw error;
    return Response.json({ok:true,request_id:data.id,request_number:data.request_number},{headers});
  }catch(e){return Response.json({error:e.message||"Unable to submit request"},{status:400,headers});}
});
