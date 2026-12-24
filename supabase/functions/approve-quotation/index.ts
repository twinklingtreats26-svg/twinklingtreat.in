// Only super_admin/admin may approve a quotation. Approval is an explicit, audited action.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"https://twinklingtreats26-svg.github.io","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return Response.json({error:"Method not allowed"},{status:405,headers:cors});
 try{
  const auth=req.headers.get("Authorization");if(!auth)throw new Error("Authentication required");
  const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const userClient=createClient(url,anon,{global:{headers:{Authorization:auth}});
  const {data:{user},error:authError}=await userClient.auth.getUser();if(authError||!user)throw new Error("Invalid session");
  const admin=createClient(url,service);
  const {data:roles,error:roleError}=await admin.from("user_roles").select("role").eq("user_id",user.id);
  if(roleError||!roles?.some(r=>["super_admin","admin"].includes(r.role)))throw new Error("Only an administrator can approve quotations.");
  const body=await req.json();const id=String(body.quotation_id||"");
  if(!/^[0-9a-f-]{36}$/i.test(id))throw new Error("Invalid quotation.");
  const {data:q,error:qe}=await admin.from("quotations").select("id,request_id,status,pdf_path,total_paise,advance_paise,valid_until").eq("id",id).single();
  if(qe||!q)throw new Error("Quotation not found.");
  if(q.status!=="draft")throw new Error("Only draft quotations can be approved.");
  if(!q.pdf_path||!q.pdf_path.endsWith(".pdf"))throw new Error("Generate and upload the quotation PDF before approval.");
  if(q.total_paise<=0)throw new Error("Quotation total must be greater than zero.");
  if(q.valid_until<new Date().toISOString().slice(0,10))throw new Error("Quotation validity date has passed.");
  const {data:items,error:ie}=await admin.from("quotation_items").select("id").eq("quotation_id",id);
  if(ie||!items?.length)throw new Error("Add at least one priced quotation item.");
  const now=new Date().toISOString();
  const {error:updateError}=await admin.from("quotations").update({status:"approved",approved_by:user.id,approved_at:now,updated_at:now}).eq("id",id).eq("status","draft");
  if(updateError)throw updateError;
  const {error:reqError}=await admin.from("order_requests").update({status:"approved",updated_at:now}).eq("id",q.request_id);
  if(reqError)throw reqError;
  await admin.from("admin_activity_logs").insert({admin_id:user.id,action:"quotation.approved",entity_type:"quotation",entity_id:id,metadata:{total_paise:q.total_paise}});
  const {data:signed,error:signError}=await admin.storage.from("quotation-pdfs").createSignedUrl(q.pdf_path,60*60*24*7);
  if(signError)throw signError;
  const {data:request,error:requestError}=await admin.from("order_requests").select("customer_name,customer_phone,customer_email,request_number").eq("id",q.request_id).single();
  if(requestError)throw requestError;
  const {data:quote,error:quoteError}=await admin.from("quotations").select("quotation_number,total_paise,advance_paise,valid_until,customer_message").eq("id",id).single();
  if(quoteError)throw quoteError;
  return Response.json({ok:true,customer:request,quotation:quote,pdf_url:signed.signedUrl},{headers:cors});
 }catch(e){return Response.json({error:e.message||"Approval failed"},{status:400,headers:cors});}
});
