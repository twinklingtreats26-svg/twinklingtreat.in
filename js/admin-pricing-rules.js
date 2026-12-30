(function(){
"use strict";
const cfg=window.TWINKLING_TREATS_SUPABASE;
if(!cfg||!window.supabase)return;
const db=window.supabase.createClient(cfg.url,cfg.publishableKey);
const $=id=>document.getElementById(id);
const rupees=p=>new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR"}).format((Number(p)||0)/100);
async function loadElectricity(){
 const {data,error}=await db.from("pricing_settings").select("electricity_cost_paise,delivery_cost_paise").eq("id",true).single();
 if(error){$("setting-electricity").value="50";return;}
 $("setting-electricity").value=(Number(data.electricity_cost_paise)||0)/100;
 $("setting-delivery-reference").textContent="Current default delivery reference: "+rupees(data.delivery_cost_paise)+". Delivery is quoted separately and applied once per order; it is not included in recipe unit price.";
}
async function saveElectricity(){
 const value=Number($("setting-electricity").value);
 if(!Number.isFinite(value)||value<0){$("page-message").textContent="Enter a valid electricity cost.";return;}
 const {data}=await db.auth.getUser();
 if(!data?.user){$("page-message").textContent="Please sign in again.";return;}
 const {error}=await db.from("pricing_settings").update({
  electricity_cost_paise:Math.round(value*100),updated_by:data.user.id,updated_at:new Date().toISOString()
 }).eq("id",true);
 $("page-message").textContent=error?"Electricity setting not saved: "+error.message:"Electricity cost saved.";
}
document.addEventListener("DOMContentLoaded",()=>{
 const form=$("pricing-settings-form");
 if(!form||!$("setting-electricity"))return;
 form.addEventListener("submit",saveElectricity);
 loadElectricity();
});
})();