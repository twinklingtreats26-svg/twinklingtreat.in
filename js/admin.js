(function(){
"use strict";
const cfg=window.TWINKLING_TREATS_SUPABASE;
if(!cfg||!window.supabase)return;
const db=window.supabase.createClient(cfg.url,cfg.publishableKey);
const el=id=>document.getElementById(id);
const say=(id,msg)=>{if(el(id))el(id).textContent=msg;};
const safe=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const money=n=>new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:0}).format((Number(n)||0)/100);
let categories=[];
let productCache=[];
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
function closeProductForm(){el("product-form").hidden=true;el("product-form").reset();el("product-id").value="";el("product-form-title").textContent="Add a product";el("product-active").checked=true;}
function openProductForm(product){
 el("product-form").hidden=false;
 el("product-form-title").textContent=product?"Edit product":"Add a product";
 el("product-id").value=product?product.id:"";
 el("product-name").value=product?product.name:"";
 el("product-category").value=product?product.category_id||"":"";
 el("product-description").value=product?product.description||"":"";
 el("product-featured").checked=!!(product&&product.featured);
 el("product-active").checked=product?!!product.active:true;
 el("product-form").scrollIntoView({behavior:"smooth",block:"nearest"});
}
async function loadCategories(){
 const res=await db.from("categories").select("id,name,slug").order("sort_order").order("name");
 if(res.error)throw res.error;
 categories=res.data||[];
 el("product-category").innerHTML='<option value="">Choose category</option>'+categories.map(c=>'<option value="'+safe(c.id)+'">'+safe(c.name)+'</option>').join("");
}
async function saveProduct(event){
 event.preventDefault();
 const button=el("save-product-button");button.disabled=true;say("dashboard-message","Saving product…");
 const name=el("product-name").value.trim();
 const categoryId=el("product-category").value;
 const payload={name,slug:name.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,""),category_id:categoryId||null,description:el("product-description").value.trim()||null,featured:el("product-featured").checked,active:el("product-active").checked,updated_at:new Date().toISOString()};
 const id=el("product-id").value;
 const res=id?await db.from("products").update(payload).eq("id",id):await db.from("products").insert(payload);
 button.disabled=false;
 if(res.error){say("dashboard-message","Could not save product: "+res.error.message);return;}
 say("dashboard-message",id?"Product updated successfully.":"Product added successfully.");
 closeProductForm();await load();
}
async function load(){
 const user=await staff();if(!user)return;say("admin-identity",user.email||"Signed in");
 const results=await Promise.all([
  db.from("products").select("id,name,slug,category_id,description,featured,active,categories(name),product_variants(id)").order("name").limit(200),
  db.from("orders").select("id,order_number,customer_name_snapshot,delivery_date,total_paise,payment_status,order_status").order("created_at",{ascending:false}).limit(50)
 ]);
 const pr=results[0],or=results[1];
 if(pr.error||or.error){say("dashboard-message","Could not load data. Confirm both migrations are applied and the administrator role is configured.");console.error(pr.error||or.error);return;}
 productCache=pr.data||[];const orders=or.data||[];
 el("stat-products").textContent=productCache.filter(p=>p.active).length;
 el("stat-orders").textContent=orders.length;
 el("stat-new").textContent=orders.filter(o=>o.order_status==="new").length;
 el("products-body").innerHTML=productCache.length?productCache.map(p=>"<tr><td>"+safe(p.name)+(p.featured?' <span class="small muted">· Featured</span>':"")+"</td><td>"+safe(p.categories&&p.categories.name||"—")+"</td><td>"+(p.active?"Yes":"No")+"</td><td>"+((p.product_variants||[]).length)+"</td><td><button type=\"button\" class=\"edit-product\" data-edit-product=\""+safe(p.id)+"\">Edit</button></td></tr>").join(""):'<tr><td colspan="5">No products found.</td></tr>';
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
if(el("add-product-button"))el("add-product-button").addEventListener("click",()=>openProductForm(null));
if(el("cancel-product-button"))el("cancel-product-button").addEventListener("click",closeProductForm);
if(el("product-form"))el("product-form").addEventListener("submit",saveProduct);
if(el("products-body"))el("products-body").addEventListener("click",event=>{const button=event.target.closest("[data-edit-product]");if(!button)return;const product=productCache.find(p=>p.id===button.dataset.editProduct);if(product)openProductForm(product);});
if(el("dashboard-message"))(async()=>{try{await loadCategories();await load();}catch(error){say("dashboard-message","Could not load categories: "+error.message);}})();
})();