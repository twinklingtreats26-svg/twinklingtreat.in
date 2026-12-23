// Supabase Edge Function: razorpay-webhook
// Required secret: RAZORPAY_WEBHOOK_SECRET, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
function hex(bytes:Uint8Array){return [...bytes].map(b=>b.toString(16).padStart(2,"0")).join("");}
async function hmac(secret:string,message:string){const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);return hex(new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(message))));}
Deno.serve(async req=>{
 if(req.method!=="POST")return new Response("Method not allowed",{status:405});
 try{
  const raw=await req.text(),signature=req.headers.get("x-razorpay-signature")||"",secret=Deno.env.get("RAZORPAY_WEBHOOK_SECRET");
  if(!secret)throw new Error("Webhook secret is not configured");
  const expected=await hmac(secret,raw);
  if(signature.length!==expected.length||![...signature].every((c,i)=>c===expected[i]))return new Response("Invalid signature",{status:401});
  const event=JSON.parse(raw),eventId=String(req.headers.get("x-razorpay-event-id")||"");
  if(!eventId)throw new Error("Missing event identifier");
  const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const {error:insertError}=await db.from("payment_webhook_events").insert({provider_event_id:eventId,event_type:String(event.event||"unknown"),payload:event});
  if(insertError){if(insertError.code==="23505")return Response.json({ok:true,duplicate:true});throw insertError;}
  if(event.event==="payment.captured"){
    const entity=event.payload?.payment?.entity,providerPaymentId=entity?.id,providerOrderId=entity?.order_id;
    if(providerPaymentId&&providerOrderId){
      const {data:payment,error}=await db.from("payments").select("id,order_id,amount_paise").eq("provider_order_id",providerOrderId).maybeSingle();
      if(error)throw error;
      if(payment&&Number(entity.amount)===payment.amount_paise){
        const {error:pe}=await db.from("payments").update({provider_payment_id:providerPaymentId,status:"paid",verified_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq("id",payment.id);
        if(pe)throw pe;
        const {data:rows}=await db.from("payments").select("status,amount_paise").eq("order_id",payment.order_id);
        const total=(rows||[]).filter(x=>x.status==="paid").reduce((n,x)=>n+x.amount_paise,0);
        const {data:order}=await db.from("orders").select("total_paise").eq("id",payment.order_id).single();
        const status=total>=order.total_paise?"paid":total>0?"partially_paid":"pending";
        const {error:oe}=await db.from("orders").update({payment_status:status,amount_due_paise:Math.max(0,order.total_paise-total),updated_at:new Date().toISOString()}).eq("id",payment.order_id);
        if(oe)throw oe;
      }
    }
  }
  await db.from("payment_webhook_events").update({processed_at:new Date().toISOString()}).eq("provider_event_id",eventId);
  return Response.json({ok:true});
 }catch(e){return Response.json({error:e.message||"Webhook processing failed"},{status:400});}
});
