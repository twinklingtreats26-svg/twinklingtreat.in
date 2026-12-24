(function(){
"use strict";
const cfg=window.TWINKLING_TREATS_SUPABASE;if(!cfg||!window.supabase)return;
const db=window.supabase.createClient(cfg.url,cfg.publishableKey),$=id=>document.getElementById(id);
const safe=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let rows=[];
function msg(v){$("page-message").textContent=v;}
async function authorize(){const {data,error}=await db.auth.getUser(),u=data?.user;if(error||!u){location.replace("login.html");return false;}const r=await db.from("user_roles").select("role").eq("user_id",u.id);if(r.error||!r.data?.some(x=>["super_admin","admin","order_manager"].includes(x.role))){await db.auth.signOut();location.replace("login.html?error=unauthorized");return false;}$("admin-identity").textContent=u.email||"Signed in";return true;}
function render(){const q=$("enquiry-search").value.trim().toLowerCase(),f=$("enquiry-filter").value;const list=rows.filter(x=>(!f||x.status===f)&&(!q||[x.customer_name,x.phone,x.email,x.details,x.occasion].some(v=>String(v||"").toLowerCase().includes(q))));$("enquiries-body").innerHTML=list.map(x=>'<tr><td>'+safe(new Date(x.created_at).toLocaleString("en-IN"))+'</td><td><strong>'+safe(x.customer_name)+'</strong><br><span class="small">'+safe(x.phone)+'</span><br><span class="small">'+safe(x.email||"")+'</span></td><td>'+safe(x.enquiry_type.replaceAll("_"," "))+'<br>'+safe(x.occasion||"—")+'</td><td>'+safe(x.preferred_date||"—")+'</td><td class="details-cell">'+safe(x.details)+'</td><td><select data-status="'+safe(x.id)+'">'+["new","contacted","quoted","converted","closed"].map(s=>'<option '+(s===x.status?"selected":"")+'>'+s+'</option>').join("")+'</select></td><td><textarea data-note="'+safe(x.id)+'" rows="2" maxlength="2000">'+safe(x.internal_note||"")+'</textarea></td><td>'+(x.matched_customer_id?'<span class="small">Linked</span>':'<button class="secondary compact" data-link-customer="'+safe(x.id)+'" type="button">Create / link</button>')+'</td><td><button class="secondary compact" data-save="'+safe(x.id)+'" type="button">Save</button></td></tr>').join("")||'<tr><td colspan="9">No matching enquiries.</td></tr>';}
async function load(){if(!await authorize())return;msg("Loading enquiries…");const r=await db.from("customer_enquiries").select("id,customer_name,phone,email,enquiry_type,occasion,preferred_date,details,status,internal_note,matched_customer_id,created_at").order("created_at",{ascending:false}).limit(500);if(r.error){msg("Could not load enquiries: "+r.error.message);return;}rows=r.data||[];render();msg(rows.length+" enquiries loaded.");}

$("enquiries-body").addEventListener("click",async e=>{
 const b=e.target.closest("[data-link-customer]");if(!b)return;
 const id=b.dataset.linkCustomer,x=rows.find(v=>v.id===id);if(!x)return;
 const digits=String(x.phone||"").replace(/\D/g,"");let phone=String(x.phone||"").trim();
 if(/^\d{10}$/.test(digits))phone="+91"+digits;
 else if(/^91\d{10}$/.test(digits))phone="+"+digits;
 else if(!/^\+[1-9]\d{7,14}$/.test(phone)){msg("Cannot safely match this phone. Correct it before linking.");return;}
 b.disabled=true;
 try{
  let found=await db.from("customers").select("id").eq("phone_e164",phone).maybeSingle();
  if(found.error)throw found.error;let customerId=found.data?.id;
  if(!customerId){
   const created=await db.from("customers").insert({full_name:x.customer_name,phone_e164:phone,email:x.email||null,marketing_consent:false}).select("id").single();
   if(created.error){if(created.error.code!=="23505")throw created.error;const retry=await db.from("customers").select("id").eq("phone_e164",phone).single();if(retry.error)throw retry.error;customerId=retry.data.id;}
   else customerId=created.data.id;
  }
  const linked=await db.from("customer_enquiries").update({matched_customer_id:customerId,updated_at:new Date().toISOString()}).eq("id",id);
  if(linked.error)throw linked.error;
  const auth=await db.auth.getUser();
  const activity=await db.from("customer_interactions").insert({customer_id:customerId,interaction_type:"other",summary:"Enquiry linked: "+x.enquiry_type.replaceAll("_"," ")+" — "+x.details.slice(0,1600),outcome:"Enquiry #"+id,created_by:auth.data?.user?.id||null});
  x.matched_customer_id=customerId;
  msg(activity.error?"Customer linked; activity entry failed: "+activity.error.message:"Enquiry linked. Marketing consent remains off.");
  render();
 }catch(err){msg("Could not link customer: "+(err.message||String(err)));}
 finally{b.disabled=false;}
});
$("enquiries-body").addEventListener("click",async e=>{const b=e.target.closest("[data-save]");if(!b)return;const id=b.dataset.save,status=$("enquiries-body").querySelector('[data-status="'+id+'"]').value,note=$("enquiries-body").querySelector('[data-note="'+id+'"]').value.trim();b.disabled=true;const r=await db.from("customer_enquiries").update({status,internal_note:note,updated_at:new Date().toISOString()}).eq("id",id);b.disabled=false;if(r.error){msg("Save failed: "+r.error.message);return;}const x=rows.find(v=>v.id===id);if(x){x.status=status;x.internal_note=note;}msg("Enquiry updated.");render();});
$("enquiry-search").addEventListener("input",render);$("enquiry-filter").addEventListener("change",render);$("refresh-button").addEventListener("click",()=>load().catch(e=>msg(e.message)));$("logout-button").addEventListener("click",async()=>{await db.auth.signOut();location.replace("login.html");});load().catch(e=>msg("Could not load enquiries: "+e.message));
})();