// Supabase Edge Function: admin-order-transition
// Required secrets: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors={ "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods":"POST, OPTIONS" };
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return new Response("Method not allowed",{status:405,headers:cors});
 try{
  const auth=req.headers.get("Authorization");if(!auth)throw new Error("Authentication required");
  const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const userClient=createClient(url,anon,{global:{headers:{Authorization:auth}}});
  const {data:{user},error:ue}=await userClient.auth.getUser();if(ue||!user)throw new Error("Invalid session");
  const admin=createClient(url,service);
  const {data:roles,error:re}=await admin.from("user_roles").select("role").eq("user_id",user.id);
  if(re||!roles?.some(x=>["super_admin","admin","order_manager"].includes(x.role)))throw new Error("Not authorized");
  const body=await req.json();const allowed=["new","confirmed","preparing","ready","out_for_delivery","delivered","cancelled"];
  if(typeof body.order_id!=="string"||!allowed.includes(body.new_status))throw new Error("Invalid order transition request");
  const {error}=await admin.rpc("admin_transition_order",{p_order_id:body.order_id,p_new_status:body.new_status,p_note:String(body.note||"").slice(0,1000),p_actor:user.id});
  if(error)throw error;
  return Response.json({ok:true},{headers:cors});
 }catch(e){return Response.json({error:e.message||"Request failed"},{status:400,headers:cors});}
});
