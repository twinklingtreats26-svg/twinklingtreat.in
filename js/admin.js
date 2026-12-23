(function(){
"use strict";
const cfg=window.TWINKLING_TREATS_SUPABASE;
if(!cfg||!window.supabase)return;
const db=window.supabase.createClient(cfg.url,cfg.publishableKey);
const el=id=>document.getElementById(id);
const say=(id,msg)=>{if(el(id))el(id).textContent=msg;};
const safe=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const money=n=>new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:0}).format((Number(n)||0)/100);
async function staff(){
 const result=await db.auth.getUser(),user=result.data&&result.data.user;
 if(result.error||!user){location.replace("login.html");return null;}
 const rr=await db.from("user_roles").select("role").eq("user_id",user.id);
 if(rr.error||!rr.data||!rr.data.some(x=>["super_admin","admin","order_manager","content_manager"].includes(x.role))){await db.auth.signOut();location.replace("login.html?error=unauthorized");return null;}
 return user;
}
function setupLogin(){
 const form=el("login-form");if(!form)return;
 form.addEventListener("submit",async e=>{
  e.preventDefault();const btn=form.querySelector("button");btn.disabled=true;say("login-message","Signing in…");
  const res=await db.auth.signInWithPassword({email:el("email").value.trim(),password:el("password").value});
  if(res.error){say("login-message",res.error.message);btn.disabled=false;return;}
  const rr=await db.from("user_roles").select("role").eq("user_id",res.data.user.id);
  if(rr.error||!rr.data.some(x=>["super_admin","admin","order_manager","content_manager"].includes(x.role))){await db.auth.signOut();say("login-message","This account does not have administrator access.");btn.disabled=false;return;}
  location.replace("dashboard.html");
 });
 if(new URLSearchParams(location.search).has("error"))say("login-message","Administrator access is required.");
}
async function load(){
 const user=await staff();if(!user)return;say("admin-identity",user.email||"Signed in");
 const results=await Promise.all([
  db.from("products").select("id,name,active,categories(name),product_variants(id)").order("name").limit(200),
  db.from("orders").select("id,order_number,customer_name_snapshot,delivery_date,total_paise,payment_status,order_status").order("created_at",{ascending:false}).limit(50)
 ]);
 const pr=results[0],or=results[1];
 if(pr.error||or.error){say("dashboard-message","Could not load data. Confirm both migrations are applied and the administrator role is configured.");console.error(pr.error||or.error);return;}
 const products=pr.data||[],orders=or.data||[];
 el("stat-products").textContent=products.filter(p=>p.active).length;
 el("stat-orders").textContent=orders.length;
 el("stat-new").textContent=orders.filter(o=>o.order_status==="new").length;
 el("products-body").innerHTML=products.length?products.map(p=>"<tr><td>"+safe(p.name)+"</td><td>"+safe(p.categories&&p.categories.name||"—")+"</td><td>"+(p.active?"Yes":"No")+"</td><td>"+((p.product_variants||[]).length)+"</td></tr>").join(""):'<tr><td colspan="4">No products found.</td></tr>';
 const states=["new","confirmed","preparing","ready","out_for_delivery","delivered","cancelled"];
 el("orders-body").innerHTML=orders.length?orders.map(o=>"<tr><td>#"+safe(o.order_number)+"</td><td>"+safe(o.customer_name_snapshot)+"</td><td>"+safe(o.delivery_date)+"</td><td>"+money(o.total_paise)+"</td><td>"+safe(o.payment_status)+"</td><td>"+safe(o.order_status)+"</td><td><select aria-label=\"Update order status\" data-order-id=\""+safe(o.id)+"\">"+states.map(s=>"<option value=\""+s+"\" "+(s===o.order_status?"selected":"")+">"+s.replaceAll("_"," ")+"</option>").join("")+"</select></td></tr>").join(""):'<tr><td colspan="7">No orders found.</td></tr>';
 el("orders-body").querySelectorAll("select").forEach(sel=>sel.addEventListener("change",async()=>{
  sel.disabled=true;const next=sel.value;
  const upd=await db.from("orders").update({order_status:next,updated_at:new Date().toISOString()}).eq("id",sel.dataset.orderId);
  if(upd.error)say("dashboard-message","Order update failed: "+upd.error.message);
  else say("dashboard-message","Order status updated. Status-history automation will be added with the secure order workflow.");
  await load();
 }));
}
if(el("login-form"))setupLogin();
if(el("logout-button"))el("logout-button").addEventListener("click",async()=>{await db.auth.signOut();location.replace("login.html");});
if(el("refresh-button"))el("refresh-button").addEventListener("click",load);
if(el("dashboard-message"))load();
})();
