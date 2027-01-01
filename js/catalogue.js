(function(){
"use strict";
const WHATSAPP="918530134828",BUCKET="product-images";
const $=id=>document.getElementById(id);
const safe=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const cfg=window.TWINKLING_TREATS_SUPABASE;
let db=null,products=[],category="all",query="";
if(cfg?.url&&cfg?.publishableKey&&window.supabase?.createClient)db=window.supabase.createClient(cfg.url,cfg.publishableKey);
function price(paise){return new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:0}).format(Number(paise||0)/100);}
function whatsapp(name){const msg="Hello Twinkling Treats! I would like to enquire about "+name+". Please share available sizes, customisation options and pricing.";window.open("https://wa.me/"+WHATSAPP+"?text="+encodeURIComponent(msg),"_blank","noopener");}
function render(){
 const shown=products.filter(p=>(category==="all"||p.category===category)&&(!query||[p.name,p.description,p.category].join(" ").toLowerCase().includes(query)));
 $("catalogueStatus").hidden=shown.length>0;
 $("catalogueStatus").textContent=products.length?"No products match your search.":"Our catalogue is being refreshed. Please contact us on WhatsApp for today's collection.";
 $("catalogueGrid").innerHTML=shown.map(p=>{
  const priceText=p.variants.length?"From "+price(Math.min(...p.variants.map(v=>Number(v.price_paise)))):"Price on enquiry";
  return '<article class="catalogue-product"><div class="catalogue-product-image">'+(p.image?'<img src="'+safe(p.image)+'" alt="'+safe(p.alt||p.name)+'" loading="lazy">':'<span aria-hidden="true">♡</span>')+'</div><div class="catalogue-product-copy"><h2>'+safe(p.name)+'</h2><p>'+safe(p.description||"Handcrafted eggless treat, freshly made to order.")+'</p><div class="catalogue-product-meta"><span class="catalogue-price">'+safe(priceText)+'</span><button class="catalogue-enquire" type="button" data-enquire="'+safe(p.name)+'">Enquire ↗</button></div></div></article>';
 }).join("");
}
function filters(){
 const cats=[...new Set(products.map(p=>p.category).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
 $("catalogueFilters").innerHTML='<button class="'+(category==="all"?"active":"")+'" type="button" data-category="all">All treats</button>'+cats.map(c=>'<button class="'+(category===c?"active":"")+'" type="button" data-category="'+safe(c)+'">'+safe(c)+'</button>').join("");
}
async function load(){
 $("catalogueYear").textContent=new Date().getFullYear();
 if(!db){$("catalogueStatus").textContent="Catalogue service is temporarily unavailable. Please contact us on WhatsApp.";return;}
 try{
  const {data,error}=await db.from("products").select("id,name,description,featured,sort_order,categories(name),product_variants(id,label,price_paise,active,sort_order),product_images(storage_path,alt_text,sort_order)").eq("active",true).order("sort_order",{ascending:true}).order("name",{ascending:true});
  if(error)throw error;
  products=(data||[]).map(p=>{
   const cat=Array.isArray(p.categories)?p.categories[0]?.name:p.categories?.name;
   const variants=(p.product_variants||[]).filter(v=>v.active!==false).sort((a,b)=>(a.sort_order||0)-(b.sort_order||0));
   const photo=(p.product_images||[]).slice().sort((a,b)=>(a.sort_order||0)-(b.sort_order||0))[0];
   const image=photo?db.storage.from(BUCKET).getPublicUrl(photo.storage_path).data.publicUrl:"";
   return {name:p.name,description:p.description||"",category:cat||"Treats",variants,image,alt:photo?.alt_text||p.name};
  });
  filters();render();
 }catch(err){console.error("Catalogue load failed",err);$("catalogueStatus").textContent="We couldn't load the catalogue right now. Please try again shortly or contact us on WhatsApp.";}
}
$("catalogueFilters").addEventListener("click",e=>{const b=e.target.closest("[data-category]");if(!b)return;category=b.dataset.category;filters();render();});
$("catalogueSearch").addEventListener("input",e=>{query=e.target.value.trim().toLowerCase();render();});
$("catalogueGrid").addEventListener("click",e=>{const b=e.target.closest("[data-enquire]");if(b)whatsapp(b.dataset.enquire);});
load();
})();