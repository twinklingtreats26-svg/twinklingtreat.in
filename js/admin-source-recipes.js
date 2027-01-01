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

async function downloadRecipePdf(){
 if(!activeRecipe){say("Open a recipe first.");return;}
 if(!window.jspdf?.jsPDF){say("PDF generator is still loading. Please refresh and try again.");return;}
 const {recipe:r,ingredients,steps,variations}=activeRecipe;
 say("Preparing recipe PDF…");
 try{
  const {jsPDF}=window.jspdf;
  const pdf=new jsPDF({orientation:"portrait",unit:"mm",format:"a4"});
  const pageW=210,margin=16,usable=pageW-margin*2;
  const burgundy=[116,27,59],ink=[47,37,41],muted=[110,91,99];
  let y=18;
  const addPageIfNeeded=(needed=8)=>{if(y+needed>280){pdf.addPage();y=18;}};
  const text=(value,x,yy,width,size=10,style="normal",color=ink)=>{
   pdf.setFont("helvetica",style);pdf.setFontSize(size);pdf.setTextColor(...color);
   const lines=pdf.splitTextToSize(String(value??"—"),width);
   pdf.text(lines,x,yy);return lines.length*size*0.42;
  };
  try{
   const img=new Image();img.crossOrigin="anonymous";img.src=new URL("../assets/TT-Logo.webp",location.href).href;
   await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=reject;});
   const canvas=document.createElement("canvas");canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
   canvas.getContext("2d").drawImage(img,0,0);
   const data=canvas.toDataURL("image/png"),w=Math.min(42,usable),h=w/(img.naturalWidth/img.naturalHeight);
   pdf.addImage(data,"PNG",(pageW-w)/2,y,w,Math.min(h,27));y+=Math.min(h,27)+9;
  }catch(_){text("TWINKLING TREATS",margin,y,usable,18,"bold",burgundy);y+=13;}
  pdf.setDrawColor(...burgundy);pdf.setLineWidth(0.8);pdf.line(margin,y,pageW-margin,y);y+=10;
  y+=text(r.source_recipe_id+" — "+r.recipe_name,margin,y,usable,19,"bold",burgundy)+5;
  [["Category",r.category||"—"],["Yield",r.yield_text||"Not specified"],["Temperature",r.temperature_text||"—"],["Baking / Setting Time",r.baking_time_text||"—"],["Pan / Mould",r.pan_mould_text||"—"]].forEach(([a,b])=>{addPageIfNeeded(7);y+=text(a+": "+b,margin,y,usable,9)+2;});
  if(r.source_notes){y+=3;addPageIfNeeded(12);y+=text("Source notes: "+r.source_notes,margin,y,usable,9,"italic",muted)+3;}
  const section=h=>{addPageIfNeeded(16);y+=5;text(h,margin,y,usable,13,"bold",burgundy);y+=7;};
  section("Ingredients");
  const col1=usable*0.68,col2=usable-col1;
  const drawRow=(a,b,header=false)=>{
   pdf.setFont("helvetica",header?"bold":"normal");pdf.setFontSize(9);
   const l1=pdf.splitTextToSize(String(a??""),col1-5),l2=pdf.splitTextToSize(String(b??""),col2-5);
   const lines=Math.max(l1.length,l2.length,1),rh=Math.max(8,lines*4.5+3);addPageIfNeeded(rh+1);
   if(header){pdf.setFillColor(...burgundy);pdf.setTextColor(255,255,255);}else{pdf.setFillColor(255,255,255);pdf.setTextColor(...ink);}
   pdf.rect(margin,y,usable,rh,"F");pdf.setDrawColor(216,205,208);pdf.rect(margin,y,usable,rh);pdf.line(margin+col1,y,margin+col1,y+rh);
   pdf.text(l1,margin+2.5,y+5);pdf.text(l2,margin+col1+2.5,y+5);y+=rh;
  };
  drawRow("Ingredient","Quantity",true);
  (ingredients.length?ingredients:[{ingredient_text:"No ingredient rows imported.",quantity_text:""}]).forEach(x=>drawRow(x.ingredient_text,x.quantity_text));
  section("Method");
  if(!steps.length){addPageIfNeeded(8);text("No method steps imported.",margin,y,usable,10);y+=7;}
  steps.forEach((s,i)=>{const lines=pdf.splitTextToSize(String(s.method_text??""),usable-10),h=lines.length*4.7+3;addPageIfNeeded(h+2);pdf.setFont("helvetica","bold");pdf.setFontSize(9);pdf.setTextColor(...burgundy);pdf.text(String(i+1)+".",margin,y);pdf.setFont("helvetica","normal");pdf.setTextColor(...ink);pdf.text(lines,margin+8,y);y+=h+3;});
  if(variations.length){section("Variations / Add-ons");variations.forEach(v=>{const lines=pdf.splitTextToSize("• "+String(v.variation_text??""),usable-4);addPageIfNeeded(lines.length*4.7+3);pdf.setFont("helvetica","normal");pdf.setFontSize(9);pdf.setTextColor(...ink);pdf.text(lines,margin+2,y);y+=lines.length*4.7+3;});}
  const pages=pdf.getNumberOfPages();
  for(let p=1;p<=pages;p++){pdf.setPage(p);pdf.setFont("helvetica","normal");pdf.setFontSize(8);pdf.setTextColor(...muted);pdf.text("Twinkling Treats · Premium Home Bakery",pageW/2,287,{align:"center"});pdf.text(p+" / "+pages,pageW-margin,287,{align:"right"});}
  const slug=String(r.recipe_name||"recipe").normalize("NFKD").replace(/[^a-z0-9]+/gi,"_").replace(/^_|_$/g,"");
  pdf.save(String(r.source_recipe_id||"Recipe")+"_"+slug+".pdf");say("Recipe PDF downloaded successfully.");
 }catch(error){console.error(error);say("Could not generate PDF: "+(error.message||"Please try again."));}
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