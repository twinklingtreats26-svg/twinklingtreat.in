(function(){
"use strict";
const cfg=window.TWINKLING_TREATS_SUPABASE;if(!cfg||!window.supabase)return;
const db=window.supabase.createClient(cfg.url,cfg.publishableKey),$=id=>document.getElementById(id);
const safe=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let customers=[];
function msg(v){$("page-message").textContent=v;}
async function authorize(){
 const {data,error}=await db.auth.getUser(),u=data?.user;
 if(error||!u){location.replace("login.html");return null;}
 const r=await db.from("user_roles").select("role").eq("user_id",u.id);
 if(r.error||!r.data?.some(x=>["super_admin","admin","order_manager"].includes(x.role))){
  await db.auth.signOut();location.replace("login.html?error=unauthorized");return null;
 }
 $("admin-identity").textContent=u.email||"Signed in";return u;
}
function current(){return customers.find(x=>x.id===$("customer-select").value);}
function renderCustomer(){
 const c=current();
 $("customer-summary").textContent=c?c.full_name+" · "+c.phone_e164+(c.email?" · "+c.email:""):"Choose a customer to view their activity history.";
}
async function loadActivity(){
 const c=current();renderCustomer();
 if(!c){$("activity-body").innerHTML='<tr><td colspan="5">Select a customer.</td></tr>';return;}
 $("activity-body").innerHTML='<tr><td colspan="5">Loading activity…</td></tr>';
 const r=await db.from("customer_interactions").select("id,interaction_type,summary,outcome,follow_up_at,created_at")
  .eq("customer_id",c.id).order("created_at",{ascending:false}).limit(200);
 if(r.error){msg("Could not load activity: "+r.error.message);return;}
 $("activity-body").innerHTML=(r.data||[]).map(x=>'<tr><td>'+safe(new Date(x.created_at).toLocaleString("en-IN"))+'</td><td>'+safe(x.interaction_type.replaceAll("_"," "))+'</td><td class="details-cell">'+safe(x.summary)+'</td><td>'+safe(x.outcome||"—")+'</td><td>'+safe(x.follow_up_at?new Date(x.follow_up_at).toLocaleString("en-IN"):"—")+'</td></tr>').join("")||'<tr><td colspan="5">No activity recorded yet.</td></tr>';
 msg((r.data||[]).length+" activity entries loaded.");
}

async function loadFollowups(){
 const body=$("followups-body");if(!body)return;
 const now=new Date().toISOString();
 const r=await db.from("customer_interactions").select("id,interaction_type,outcome,follow_up_at,customers(full_name,phone_e164)")
  .not("follow_up_at","is",null).order("follow_up_at",{ascending:true}).limit(100);
 if(r.error){body.innerHTML='<tr><td colspan="4">Could not load reminders.</td></tr>';return;}
 const list=(r.data||[]).filter(x=>x.follow_up_at);
 body.innerHTML=list.map(x=>'<tr><td>'+safe(new Date(x.follow_up_at).toLocaleString("en-IN"))+(x.follow_up_at<now?' · overdue':'')+'</td><td>'+safe(x.customers?.full_name||"Customer")+'<br>'+safe(x.customers?.phone_e164||"")+'</td><td>'+safe(x.interaction_type.replaceAll("_"," "))+'</td><td>'+safe(x.outcome||"Follow up")+'</td></tr>').join("")||'<tr><td colspan="4">No follow-ups scheduled.</td></tr>';
}
async function load(){
 const u=await authorize();if(!u)return;
 msg("Loading customers…");
 const r=await db.from("customers").select("id,full_name,phone_e164,email").order("full_name").limit(1000);
 if(r.error){msg("Could not load customers: "+r.error.message);return;}
 customers=r.data||[];
 $("customer-select").innerHTML='<option value="">Choose a customer</option>'+customers.map(c=>'<option value="'+safe(c.id)+'">'+safe(c.full_name)+' · '+safe(c.phone_e164)+'</option>').join("");
 msg(customers.length+" customers available.");await loadFollowups();
}
$("customer-select").addEventListener("change",()=>loadActivity().catch(e=>msg(e.message)));
$("interaction-form").addEventListener("submit",async e=>{
 e.preventDefault();const c=current();if(!c){msg("Please select a customer first.");return;}
 const summary=$("summary").value.trim();if(summary.length<2){msg("Please enter a short interaction summary.");return;}
 const button=$("save-interaction");button.disabled=true;
 const follow=$("follow-up").value;
 const {data,error}=await db.auth.getUser();
 if(error||!data.user){button.disabled=false;msg("Your session has expired. Please sign in again.");return;}
 const r=await db.from("customer_interactions").insert({
  customer_id:c.id,interaction_type:$("interaction-type").value,summary,
  outcome:$("outcome").value.trim()||null,
  follow_up_at:follow?new Date(follow).toISOString():null,created_by:data.user.id
 });
 button.disabled=false;
 if(r.error){msg("Could not save interaction: "+r.error.message);return;}
 $("summary").value="";$("outcome").value="";$("follow-up").value="";
 msg("Interaction saved.");await loadActivity();
});
$("refresh-button").addEventListener("click",()=>{if($("customer-select").value)loadActivity().catch(e=>msg(e.message));else load().catch(e=>msg(e.message));});
$("logout-button").addEventListener("click",async()=>{await db.auth.signOut();location.replace("login.html");});
load().catch(e=>msg("Could not load CRM activity: "+e.message));
})();