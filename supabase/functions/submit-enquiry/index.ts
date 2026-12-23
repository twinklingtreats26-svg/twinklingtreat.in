// Supabase Edge Function: submit-enquiry
// Required secrets: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors={ "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods":"POST, OPTIONS" };
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return new Response("Method not allowed",{status:405,headers:cors});
 try{
  const body=await req.json();
  const name=String(body.name||"").trim(),phone=String(body.phone||"").trim(),details=String(body.details||"").trim();
  const type=String(body.enquiry_type||"general");
  if(name.length<2||name.length>120||phone.length<8||phone.length>20||details.length<5||details.length>4000||!["general","custom_cake","collaboration"].includes(type))throw new Error("Please check the enquiry details.");
  const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const {data,error}=await db.from("customer_enquiries").insert({customer_name:name,phone,email:body.email?String(body.email).slice(0,254):null,enquiry_type:type,occasion:body.occasion?String(body.occasion).slice(0,120):null,preferred_date:body.preferred_date||null,details,consent_to_contact:body.consent_to_contact!==false}).select("id,created_at").single();
  if(error)throw error;
  return Response.json({ok:true,enquiry_id:data.id},{headers:cors});
 }catch(e){return Response.json({error:e.message||"Unable to submit enquiry"},{status:400,headers:cors});}
});
