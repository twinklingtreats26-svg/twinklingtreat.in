(function(){
"use strict";
const cfg=window.TWINKLING_TREATS_SUPABASE;if(!cfg||!window.supabase)return;
const db=window.supabase.createClient(cfg.url,cfg.publishableKey),$=id=>document.getElementById(id);
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let recipes=[],counts={};
function say(s){$("page-message").textContent=s;}
async function auth(){
 const {data,error}=await db.auth.getUser();if(error||!data?.user){location.replace("login.html");return false;}
 const r=await db.from("user_roles").select("role").eq("user_id",data.user.id);
 if(r.error||!r.data?.some(x=>["super_admin","admin","order_manager"].includes(x.role))){location.replace("login.html?error=unauthorized");return false;}
 $("admin-identity").textContent=data.user.email||"Signed in";return true;
}
function render(){
 const q=$("recipe-search").value.trim().toLowerCase(),cat=$("recipe-category").value;
 const rows=recipes.filter(r=>(!cat||r.category===cat)&&(!q||[r.recipe_name,r.category,r.source_recipe_id].some(x=>String(x||"").toLowerCase().includes(q))));
 $("recipes-body").innerHTML=rows.map(r=>'<tr><td><button type="button" class="text-button" data-recipe="'+esc(r.source_recipe_id)+'">'+esc(r.recipe_name)+'</button><br><span class="small muted">'+esc(r.source_recipe_id)+'</span></td><td>'+esc(r.category)+'</td><td>'+esc(r.yield_text||"Not specified")+'</td><td>'+Number(counts[r.source_recipe_id]||0)+'</td></tr>').join("")||'<tr><td colspan="4">No matching recipes.</td></tr>';
}
async function openRecipe(id){
 const r=recipes.find(x=>x.source_recipe_id===id);if(!r)return;
 const [ir,sr,vr]=await Promise.all([
  db.from("source_recipe_ingredients").select("ingredient_text,quantity_text,source_row_number").eq("source_recipe_id",id).order("source_row_number"),
  db.from("source_recipe_steps").select("step_number,method_text").eq("source_recipe_id",id).order("step_number"),
  db.from("source_recipe_variations").select("variation_text,source_row_number").eq("source_recipe_id",id).order("source_row_number")
 ]);
 if(ir.error||sr.error||vr.error)throw ir.error||sr.error||vr.error;
 $("detail-id").textContent=id;$("detail-name").textContent=r.recipe_name;$("detail-category").textContent=r.category||"—";
 $("detail-yield").textContent=r.yield_text||"Not specified";$("detail-temperature").textContent=r.temperature_text||"—";
 $("detail-time").textContent=r.baking_time_text||"—";$("detail-pan").textContent=r.pan_mould_text||"—";
 $("detail-notes").innerHTML=r.source_notes?'<p><strong>Source notes:</strong> '+esc(r.source_notes)+'</p>':"";
 $("detail-ingredients").innerHTML=(ir.data||[]).map(x=>'<tr><td>'+esc(x.ingredient_text)+'</td><td>'+esc(x.quantity_text)+'</td></tr>').join("")||'<tr><td colspan="2">No ingredient rows imported.</td></tr>';
 $("detail-steps").innerHTML=(sr.data||[]).map(x=>'<li>'+esc(x.method_text)+'</li>').join("")||"<li>No method steps imported.</li>";
 $("detail-variations").innerHTML=(vr.data||[]).length?'<h3>Variations / add-ons</h3><ul>'+vr.data.map(x=>'<li>'+esc(x.variation_text)+'</li>').join("")+'</ul>':"";
 $("recipe-detail").hidden=false;$("recipe-detail").scrollIntoView({behavior:"smooth",block:"start"});
}
async function load(){
 say("Loading recipe library…");
 const [rr,ir]=await Promise.all([
  db.from("source_recipe_library").select("*").order("category").order("recipe_name"),
  db.from("source_recipe_ingredients").select("source_recipe_id")
 ]);
 if(rr.error||ir.error)throw rr.error||ir.error;
 recipes=rr.data||[];counts={};(ir.data||[]).forEach(x=>counts[x.source_recipe_id]=(counts[x.source_recipe_id]||0)+1);
 const cats=[...new Set(recipes.map(x=>x.category).filter(Boolean))].sort();
 $("recipe-category").innerHTML='<option value="">All categories</option>'+cats.map(x=>'<option>'+esc(x)+'</option>').join("");
 render();say(recipes.length?recipes.length+" recipes loaded.":"Recipe tables are ready, but no source rows have been imported yet.");
}
document.addEventListener("click",e=>{const b=e.target.closest("[data-recipe]");if(b)openRecipe(b.dataset.recipe).catch(x=>say(x.message||"Could not load recipe."));});
$("recipe-search").addEventListener("input",render);$("recipe-category").addEventListener("change",render);
$("refresh-button").addEventListener("click",()=>load().catch(x=>say(x.message||"Could not refresh.")));
$("close-detail").addEventListener("click",()=>{$("recipe-detail").hidden=true;});
$("logout-button").addEventListener("click",async()=>{await db.auth.signOut();location.replace("login.html");});
auth().then(ok=>ok&&load()).catch(x=>say(x.message||"Could not load recipe library."));
})();