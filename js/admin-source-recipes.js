(function(){
"use strict";
const cfg=window.TWINKLING_TREATS_SUPABASE;if(!cfg||!window.supabase)return;
const db=window.supabase.createClient(cfg.url,cfg.publishableKey),$=id=>document.getElementById(id);
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let recipes=[],counts={},activeRecipe=null;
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
 activeRecipe={recipe:r,ingredients:ir.data||[],steps:sr.data||[],variations:vr.data||[]};
 $("detail-id").textContent=id;$("detail-name").textContent=r.recipe_name;$("detail-category").textContent=r.category||"—";
 $("detail-yield").textContent=r.yield_text||"Not specified";$("detail-temperature").textContent=r.temperature_text||"—";
 $("detail-time").textContent=r.baking_time_text||"—";$("detail-pan").textContent=r.pan_mould_text||"—";
 $("detail-notes").innerHTML=r.source_notes?'<p><strong>Source notes:</strong> '+esc(r.source_notes)+'</p>':"";
 $("detail-ingredients").innerHTML=(ir.data||[]).map(x=>'<tr><td>'+esc(x.ingredient_text)+'</td><td>'+esc(x.quantity_text)+'</td></tr>').join("")||'<tr><td colspan="2">No ingredient rows imported.</td></tr>';
 $("detail-steps").innerHTML=(sr.data||[]).map(x=>'<li>'+esc(x.method_text)+'</li>').join("")||"<li>No method steps imported.</li>";
 $("detail-variations").innerHTML=(vr.data||[]).length?'<h3>Variations / add-ons</h3><ul>'+vr.data.map(x=>'<li>'+esc(x.variation_text)+'</li>').join("")+'</ul>':"";
 $("recipe-detail").hidden=false;$("recipe-detail").scrollIntoView({behavior:"smooth",block:"start"});
}

function downloadRecipePdf(){
 if(!activeRecipe){say("Open a recipe first.");return;}
 const w=window.open("","_blank");
 if(!w){say("Please allow pop-ups for this site to create the recipe PDF.");return;}
 const {recipe:r,ingredients,steps,variations}=activeRecipe;
 const logo=new URL("../assets/TT-Logo.webp",location.href).href;
 const safe=esc;
 const ingredientRows=ingredients.map(x=>"<tr><td>"+safe(x.ingredient_text)+"</td><td>"+safe(x.quantity_text)+"</td></tr>").join("");
 const method=steps.map(x=>"<li>"+safe(x.method_text)+"</li>").join("");
 const variationList=variations.map(x=>"<li>"+safe(x.variation_text)+"</li>").join("");
 w.document.open();
 w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${safe(r.source_recipe_id)}_${safe(r.recipe_name)}</title><style>
 @page{size:A4;margin:16mm}*{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#2f2529;font-size:11pt;line-height:1.45;margin:0}
 .brand{text-align:center;border-bottom:2px solid #741b3b;padding-bottom:12px;margin-bottom:18px}.brand img{max-width:210px;max-height:85px;object-fit:contain}
 h1{font-size:21pt;color:#741b3b;margin:0 0 12px}h2{font-size:15pt;color:#8c5367;margin:18px 0 7px}
 .meta{font-size:10pt;margin:0 0 3px}.meta strong{color:#33252a}
 table{width:100%;border-collapse:collapse;margin-top:8px;font-size:10pt}th{background:#741b3b;color:#fff;text-align:left}th,td{padding:7px 9px;border:1px solid #d8cdd0}tbody tr:nth-child(even){background:#faf5f6}
 ol,ul{padding-left:23px}li{margin:0 0 7px;break-inside:avoid}.notes{margin-top:12px;font-size:10pt}
 .footer{margin-top:25px;border-top:1px solid #ddd;padding-top:8px;text-align:center;color:#806b72;font-size:8pt}
 @media screen{body{max-width:820px;margin:24px auto;padding:24px}.toolbar{position:sticky;top:0;text-align:right;background:#fff;padding:8px}.toolbar button{background:#741b3b;color:#fff;border:0;border-radius:6px;padding:10px 16px;font-size:11pt;cursor:pointer}}
 </style></head><body><div class="toolbar"><button onclick="window.print()">Download / Save as PDF</button></div>
 <header class="brand"><img src="${logo}" alt="Twinkling Treats logo"></header>
 <h1>${safe(r.source_recipe_id)} — ${safe(r.recipe_name)}</h1>
 <p class="meta"><strong>Category:</strong> ${safe(r.category||"—")} &nbsp;&nbsp; <strong>Yield:</strong> ${safe(r.yield_text||"Not specified")}</p>
 <p class="meta"><strong>Temperature:</strong> ${safe(r.temperature_text||"—")} &nbsp;&nbsp; <strong>Baking/Setting Time:</strong> ${safe(r.baking_time_text||"—")}</p>
 <p class="meta"><strong>Pan/Mould:</strong> ${safe(r.pan_mould_text||"—")}</p>
 ${r.source_notes?'<p class="notes"><strong>Source notes:</strong> '+safe(r.source_notes)+'</p>':""}
 <h2>Ingredients</h2><table><thead><tr><th>Ingredient</th><th>Quantity</th></tr></thead><tbody>${ingredientRows||'<tr><td colspan="2">No ingredient rows imported.</td></tr>'}</tbody></table>
 <h2>Method</h2><ol>${method||"<li>No method steps imported.</li>"}</ol>
 ${variationList?'<h2>Variations</h2><ul>'+variationList+'</ul>':""}
 <div class="footer">Twinkling Treats · Premium Home Bakery</div>
 <script>window.addEventListener("load",()=>setTimeout(()=>window.print(),350));<\/script></body></html>`);
 w.document.close();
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
$("download-recipe").addEventListener("click",downloadRecipePdf);
$("close-detail").addEventListener("click",()=>{$("recipe-detail").hidden=true;activeRecipe=null;});
$("logout-button").addEventListener("click",async()=>{await db.auth.signOut();location.replace("login.html");});
auth().then(ok=>ok&&load()).catch(x=>say(x.message||"Could not load recipe library."));
})();