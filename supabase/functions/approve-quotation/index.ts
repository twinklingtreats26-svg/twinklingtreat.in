// Only super_admin/admin may approve a quotation. Database approval is atomic and audited.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const allowedOrigins=new Set(["https://twinklingtreats26-svg.github.io","https://twinklingtreat26-svg.github.io","http://127.0.0.1:5500","http://localhost:5500"]);
Deno.serve(async req=>{
 const origin=req.headers.get("origin")||"";
 if(!allowedOrigins.has(origin))return new Response("Origin not allowed",{status:403});
 const headers={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"};
 if(req.method==="OPTIONS")return new Response("ok",{headers});
 if(req.method!=="POST")return Response.json({error:"Method not allowed"},{status:405,headers});
 try{
  const auth=req.headers.get("Authorization");if(!auth)throw new Error("Authentication required");
  const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const userClient=createClient(url,anon,{global:{headers:{Authorization:auth}}});
  const {data:{user},error:authError}=await userClient.auth.getUser();if(authError||!user)throw new Error("Invalid session");
  console.info("[approve-quotation] authenticated user", {userId:user.id});
  const admin=createClient(url,service);
  const {data:roles,error:roleError}=await admin.from("user_roles").select("role").eq("user_id",user.id);
  console.info("[approve-quotation] role lookup", {
   userId:user.id,
   roleError:roleError?{code:roleError.code,message:roleError.message}:null,
   roles:roles?.map(r=>r.role)??null
  });
  if(roleError||!roles?.some(r=>["super_admin","admin"].includes(r.role)))throw new Error("Only an administrator can approve quotations.");
  const body=await req.json(),id=String(body.quotation_id||"");
  if(!/^[0-9a-f-]{36}$/i.test(id))throw new Error("Invalid quotation.");
  const {data:q,error:qe}=await admin.from("quotations").select("id,request_id,pdf_path,quotation_number,total_paise,advance_paise,valid_until,customer_message").eq("id",id).single();
  if(qe||!q)throw new Error("Quotation not found.");
  const {data:signed,error:signError}=await admin.storage.from("quotation-pdfs").createSignedUrl(q.pdf_path,60*60*24*7);
  if(signError)throw signError;
  const {error:approvalError}=await admin.rpc("admin_approve_quotation",{p_quotation_id:id,p_actor:user.id});
  if(approvalError)throw approvalError;
  const {data:customer,error:customerError}=await admin.from("order_requests").select("customer_name,customer_phone,customer_email,request_number").eq("id",q.request_id).single();
  if(customerError)throw customerError;
  return Response.json({ok:true,customer,quotation:q,pdf_url:signed.signedUrl},{headers});
 }catch(e){return Response.json({error:e.message||"Approval failed"},{status:400,headers});}
});
