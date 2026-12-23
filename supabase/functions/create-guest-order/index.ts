// Supabase Edge Function: create-guest-order
// Required secrets: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY,
// RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET.
// Never trust client-supplied prices, totals, product names, or delivery fees.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:cors});
const sha=async(v:string)=>{const b=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(v));return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("");};
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});if(req.method!=="POST")return json({error:"Method not allowed"},405);
 try{
  const b=await req.json(),name=String(b.name||"").trim(),phone=String(b.phone||"").trim(),email=String(b.email||"").trim(),pin=String(b.pin_code||"").trim(),address=String(b.address||"").trim(),date=String(b.delivery_date||""),items=Array.isArray(b.items)?b.items:[];
  if(name.length<2||name.length>120||!/^[+]?[0-9 ()-]{8,20}$/.test(phone)||!/^[1-9][0-9]{5}$/.test(pin)||address.length<8||address.length>500||items.length<1||items.length>30)throw new Error("Please check your contact, delivery and cart details.");
  if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new Error("Please enter a valid email address.");
  const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const [{data:zone,error:ze},{data:settings,error:se}]=await Promise.all([db.from("delivery_zones").select("id,delivery_fee_paise").eq("pin_code",pin).eq("active",true).maybeSingle(),db.from("order_settings").select("minimum_lead_hours,max_days_in_advance").eq("id",1).single()]);
  if(ze||se)throw new Error("Unable to validate delivery settings.");if(!zone)throw new Error("Delivery is not currently available for this PIN code.");
  const day=new Date(date+"T00:00:00+05:30");if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(day.getTime()))throw new Error("Please choose a valid delivery date.");
  const localParts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date()),today=localParts.find(x=>x.type==="year")!.value+"-"+localParts.find(x=>x.type==="month")!.value+"-"+localParts.find(x=>x.type==="day")!.value;const todayUtc=Date.parse(today+"T00:00:00Z"),minDays=Math.ceil(Number(settings.minimum_lead_hours)/24),maxDays=Number(settings.max_days_in_advance);if(day.getTime()<todayUtc+minDays*86400000||day.getTime()>todayUtc+maxDays*86400000)throw new Error("The selected date is outside the current booking window.");
  const {data:blackout}=await db.from("delivery_blackout_dates").select("delivery_date").eq("delivery_date",date).eq("active",true).maybeSingle();if(blackout)throw new Error("This date is unavailable for delivery.");
  const ids=[...new Set(items.map((x:any)=>String(x.variant_id||"")))];if(ids.length!==items.length||ids.some(x=>!x))throw new Error("Invalid cart items.");
  const {data:variants,error:ve}=await db.from("product_variants").select("id,label,price_paise,product_id,products!inner(id,name,active)").in("id",ids).eq("active",true).eq("products.active",true);
  if(ve||!variants||variants.length!==ids.length)throw new Error("One or more products are no longer available.");
  const byId=new Map(variants.map((v:any)=>[v.id,v]));let subtotal=0;const snapshots=[];
  for(const item of items){const v:any=byId.get(String(item.variant_id)),q=Number(item.quantity);if(!Number.isInteger(q)||q<1||q>20)throw new Error("Invalid item quantity.");const line=v.price_paise*q;if(!Number.isSafeInteger(line)||line>50000000)throw new Error("Order amount is invalid.");subtotal+=line;snapshots.push({product_id:v.product_id,variant_id:v.id,product_name_snapshot:v.products.name,variant_label_snapshot:v.label,unit_price_paise:v.price_paise,quantity:q,line_total_paise:line});}
  const delivery=zone.delivery_fee_paise,total=subtotal+delivery;if(total<=0||total>50000000)throw new Error("Order total is outside the allowed range.");
  const e164=phone.startsWith("+")?phone.replace(/[ ()-]/g,""):"+91"+phone.replace(/\D/g,"");
  const {data:customer,error:ce}=await db.from("customers").upsert({full_name:name,phone_e164:e164,email:email||null},{onConflict:"phone_e164"}).select("id").single();if(ce)throw ce;
  const token=crypto.randomUUID()+"."+crypto.randomUUID(),tokenHash=await sha(token),{data:order,error:oe}=await db.from("orders").insert({customer_id:customer.id,customer_name_snapshot:name,customer_phone_snapshot:e164,customer_email_snapshot:email||null,delivery_zone_id:zone.id,delivery_pin_code:pin,delivery_address:address,delivery_date:date,subtotal_paise:subtotal,discount_paise:0,delivery_fee_paise:delivery,total_paise:total,amount_due_paise:total,tracking_token_hash:tokenHash,tracking_token_expires_at:new Date(Date.now()+90*86400000).toISOString()}).select("id,order_number").single();if(oe)throw oe;
  const {error:ie}=await db.from("order_items").insert(snapshots.map(x=>({...x,order_id:order.id})));if(ie){await db.from("orders").delete().eq("id",order.id);throw ie;}
  await db.from("order_status_history").insert({order_id:order.id,new_status:"new",note:"Guest checkout order created"});
  const key=Deno.env.get("RAZORPAY_KEY_ID"),secret=Deno.env.get("RAZORPAY_KEY_SECRET");if(!key||!secret)throw new Error("Payment service is not configured. Order created but payment not initiated; contact the bakery with order number "+order.order_number+".");
  const auth=btoa(key+":"+secret),rp=await fetch("https://api.razorpay.com/v1/orders",{method:"POST",headers:{"Authorization":"Basic "+auth,"Content-Type":"application/json"},body:JSON.stringify({amount:total,currency:"INR",receipt:"TT-"+order.order_number,notes:{internal_order_id:order.id}})});
  const rd=await rp.json();if(!rp.ok)throw new Error("Payment provider could not create the payment order.");
  const {error:pe}=await db.from("payments").insert({order_id:order.id,kind:"full",provider_order_id:rd.id,amount_paise:total,status:"pending"});if(pe)throw pe;
  return json({ok:true,order_number:order.order_number,tracking_token:token,razorpay:{key_id:key,order_id:rd.id,amount:total,currency:"INR"}});
 }catch(e){return json({error:e.message||"Unable to create order."},400);}
});
