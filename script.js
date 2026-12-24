// Twinkling Treats D2 — frontend interactions.
// Configure the WhatsApp number and Instagram profile before publishing.
const BUSINESS_WHATSAPP = "918530134828"; // Example: 919876543210 (country code + number, digits only)
const INSTAGRAM_URL = "https://www.instagram.com/twinklingtreats.official/";

const fallbackProducts = [
  {id:1,name:"Chocolate Truffle Cake",category:"Cakes",emoji:"🎂",description:"A rich, chocolatey celebration favourite. Available in multiple sizes.",tag:"Bestseller"},
  {id:2,name:"Pistachio Cake",category:"Cakes",emoji:"🍰",description:"A delicate nutty treat for celebrations and special moments.",tag:"Customer favourite"},
  {id:3,name:"Mocha Cake",category:"Cakes",emoji:"🧁",description:"A smooth coffee and chocolate combination for grown-up cravings.",tag:""},
  {id:4,name:"Rasmalai Cake",category:"Cakes",emoji:"🍥",description:"A festive fusion of creamy, fragrant flavours.",tag:"Special"},
  {id:5,name:"Fudgy Chocolate Brownie",category:"Brownies",emoji:"🍫",description:"Deep cocoa flavour with a soft, fudgy centre.",tag:"Rich & fudgy"},
  {id:6,name:"Classic Walnut Brownie",category:"Brownies",emoji:"🟫",description:"A chocolate bite with a little crunch.",tag:""},
  {id:7,name:"Ragi Crunch Cookies",category:"Cookies",emoji:"🥠",description:"A crisp tea-time companion with a wholesome twist.",tag:"Tea-time"},
  {id:8,name:"Choco Chip Cookies",category:"Cookies",emoji:"🍪",description:"Golden, buttery cookies dotted with chocolate.",tag:""},
  {id:9,name:"Handcrafted Chocolates",category:"Chocolates",emoji:"🍬",description:"Little handmade bites, lovely for gifting.",tag:"Gift idea"}
];
let products = [...fallbackProducts];
let catalogueSource = "fallback";
const supabaseClient = (() => {
  const cfg = window.TWINKLING_TREATS_SUPABASE;
  if (!cfg?.url || !cfg?.publishableKey || !window.supabase?.createClient) return null;
  return window.supabase.createClient(cfg.url, cfg.publishableKey);
})();
function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}

let bag = [];
let selectedProductId = null;
let activeProductFilter = "All";
let toastTimer;
let checkoutDraft = null;
const $ = (selector, root=document) => root.querySelector(selector);
const $$ = (selector, root=document) => [...root.querySelectorAll(selector)];

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2400);
}
function whatsappConfigured() {
  return /^\d{10,15}$/.test(BUSINESS_WHATSAPP);
}
function sendWhatsApp(message) {
  if (!whatsappConfigured()) {
    showToast("Add your WhatsApp number in script.js before using enquiries.");
    return;
  }
  window.open(`https://wa.me/${BUSINESS_WHATSAPP}?text=${encodeURIComponent(message)}`, "_blank", "noopener");
}
function renderProducts(filter="All") {
  const shown = filter === "All" ? products : products.filter(product => product.category === filter);
  $("#productGrid").innerHTML = shown.map(product => `
    <article class="product-card">
      <button class="product-art" type="button" data-details="${escapeHTML(product.id)}" aria-label="View ${escapeHTML(product.name)} details">
        ${product.imageUrl ? `<img src="${escapeHTML(product.imageUrl)}" alt="${escapeHTML(product.imageAlt || product.name)}" loading="lazy">` : `<span>${product.emoji || "🍰"}</span>`}
        ${product.tag ? `<small>${escapeHTML(product.tag)}</small>` : ""}
      </button>
      <div class="product-info">
        <h3>${escapeHTML(product.name)}</h3><p>${escapeHTML(product.description || "")}</p>
        <div class="product-actions"><span class="price-enquiry">${product.variants?.length ? "From " + formatPrice(Math.min(...product.variants.map(v => v.price_paise))) : "Price on enquiry"}</span>
          <button class="small-button" type="button" data-details="${escapeHTML(product.id)}">Choose size +</button>
        </div>
      </div>
    </article>`).join("");
}
async function loadStorefrontCatalogue() {
  if (!supabaseClient) return;
  try {
    const { data, error } = await supabaseClient.from("products")
      .select("id,name,description,featured,sort_order,categories(name),product_variants(id,label,price_paise,sort_order),product_images(storage_path,alt_text,sort_order)")
      .eq("active", true).order("sort_order", { ascending: true }).order("name", { ascending: true });
    if (error) throw error;
    if (!Array.isArray(data) || !data.length) return;
    products = data.map((p, index) => {
      const category = Array.isArray(p.categories) ? p.categories[0]?.name : p.categories?.name;
      const photo = [...(p.product_images || [])].sort((a,b) => a.sort_order-b.sort_order)[0];
      const variants = [...(p.product_variants || [])].filter(v => v && v.id).sort((a,b) => a.sort_order-b.sort_order);
      const imageUrl = photo ? supabaseClient.storage.from("product-images").getPublicUrl(photo.storage_path).data.publicUrl : "";
      return { id:p.id, name:p.name, category:category || "Treats", description:p.description || "", tag:p.featured ? "Featured" : "", emoji:fallbackProducts[index % fallbackProducts.length]?.emoji || "🍰", imageUrl, imageAlt:photo?.alt_text || p.name, variants };
    });
    catalogueSource = "supabase";
    const categories = [...new Set(products.map(p => p.category).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
    $("#productFilters").innerHTML = ['All', ...categories].map(category => `<button class="filter-chip ${category === activeProductFilter ? "active" : ""}" data-filter="${escapeHTML(category)}">${category === "All" ? "All treats" : escapeHTML(category)}</button>`).join("");
    if (activeProductFilter !== "All" && !categories.includes(activeProductFilter)) activeProductFilter = "All";
    $("#productFilters").querySelector('[data-filter="All"]')?.classList.toggle("active", activeProductFilter === "All");
    renderProducts(activeProductFilter);
  } catch (error) {
    console.error("Could not load Supabase catalogue; showing the existing catalogue.", error);
  }
}
function formatPrice(paise) { return new Intl.NumberFormat("en-IN", {style:"currency",currency:"INR",maximumFractionDigits:0}).format((Number(paise)||0)/100); }
function openProductDetails(id) {
  const product = products.find(item => String(item.id) === String(id));
  if (!product) return;
  selectedProductId = product.id;
  const art = $("#dialogArt");
  if (product.imageUrl) art.innerHTML = `<img src="${escapeHTML(product.imageUrl)}" alt="${escapeHTML(product.imageAlt || product.name)}">`;
  else art.textContent = product.emoji || "🍰";
  $("#dialogCategory").textContent = product.category;
  $("#dialogName").textContent = product.name;
  $("#dialogDescription").textContent = product.description;
  const selector = $("#dialogVariant");
  const variants = product.variants || [];
  selector.innerHTML = variants.length ? variants.map(v => `<option value="${escapeHTML(v.id)}">${escapeHTML(v.label)} · ${formatPrice(v.price_paise)}</option>`).join("") : '<option value="">Price and size on enquiry</option>';
  $("#dialogPrice").textContent = variants.length ? formatPrice(variants[0].price_paise) : "Price on enquiry";
  $("#dialogAdd").textContent = variants.length ? "Add to bag ＋" : "Enquire on WhatsApp ↗";
  selector.onchange = () => { const v=variants.find(x=>String(x.id)===selector.value); $("#dialogPrice").textContent=v?formatPrice(v.price_paise):"Price on enquiry"; };
  $("#productDialog").showModal();
}
function addToBag(id, variantId = null) {
  const product = products.find(item => String(item.id) === String(id));
  if (!product) return;
  const variant = (product.variants || []).find(v => String(v.id) === String(variantId)) || (product.variants || [])[0] || null;
  const key = variant ? String(variant.id) : String(product.id);
  const existing = bag.find(item => item.bagKey === key);
  if (existing) existing.quantity += 1;
  else bag.push({...product, bagKey:key, variantId:variant?.id || null, variantLabel:variant?.label || "Size to be confirmed", unitPricePaise:variant?.price_paise ?? null, quantity:1});
  renderBag();
  showToast(`${product.name}${variant ? " · " + variant.label : ""} added to your bag.`);
}
function updateQuantity(id, delta) {
  const item = bag.find(product => product.bagKey === String(id));
  if (!item) return;
  item.quantity += delta;
  if (item.quantity <= 0) bag = bag.filter(product => product.bagKey !== String(id));
  renderBag();
}
function renderBag() {
  const count = bag.reduce((sum,item) => sum + item.quantity, 0);
  $("#bagCount").textContent = count;
  if (!bag.length) {
    $("#bagItems").innerHTML = '<p class="bag-empty">Your bag is waiting for something sweet. Add a treat to get started ♡</p>';
    $("#bagSummary").textContent = "Your bag is waiting for something sweet.";
    $("#checkoutButton").disabled = true;
    $("#checkoutButton").style.opacity = ".5";
    return;
  }
  $("#bagItems").innerHTML = bag.map(item => `
    <div class="bag-line"><div class="bag-emoji">${item.emoji || "🍰"}</div>
      <div><h4>${escapeHTML(item.name)}</h4><small>${escapeHTML(item.variantLabel || "Size to be confirmed")} · ${item.unitPricePaise == null ? "Price on enquiry" : formatPrice(item.unitPricePaise)}</small>
        <div class="quantity"><button type="button" data-quantity="${escapeHTML(item.bagKey)}" data-delta="-1" aria-label="Decrease ${escapeHTML(item.name)}">−</button>
        <span>${item.quantity}</span><button type="button" data-quantity="${escapeHTML(item.bagKey)}" data-delta="1" aria-label="Increase ${escapeHTML(item.name)}">+</button></div>
      </div><button class="remove-item" type="button" data-remove="${escapeHTML(item.bagKey)}">Remove</button>
    </div>`).join("");
  $("#bagSummary").textContent = `${count} item(s) selected · We'll confirm pricing and availability with you.`;
  $("#checkoutButton").disabled = false;
  $("#checkoutButton").style.opacity = "1";
}
function openBag() {
  $("#bagDrawer").classList.add("open");
  $("#drawerBackdrop").classList.add("show");
  $("#bagDrawer").setAttribute("aria-hidden","false");
}
function closeBag() {
  $("#bagDrawer").classList.remove("open");
  $("#drawerBackdrop").classList.remove("show");
  $("#bagDrawer").setAttribute("aria-hidden","true");
}
function formValues(form) {
  return Object.fromEntries(new FormData(form).entries());
}
async function saveCustomerEnquiry(payload) {
  if (!supabaseClient) throw new Error("Enquiry service is not configured.");
  const { data, error } = await supabaseClient.functions.invoke("submit-enquiry", { body: payload });
  if (error) throw error;
  if (!data?.ok) throw new Error(data?.error || "Unable to save enquiry.");
  return data;
}

$("#productFilters").addEventListener("click", event => {
  const button = event.target.closest("[data-filter]");
  if (!button) return;
  $$(".filter-chip").forEach(chip => chip.classList.toggle("active", chip === button));
  activeProductFilter = button.dataset.filter;
  renderProducts(activeProductFilter);
});
$("#productGrid").addEventListener("click", event => {
  const addButton = event.target.closest("[data-add]");
  const detailButton = event.target.closest("[data-details]");
  if (addButton) addToBag(addButton.dataset.add);
  if (detailButton) openProductDetails(detailButton.dataset.details);
});
$("#closeProductDialog").addEventListener("click", () => $("#productDialog").close());
$("#productDialog").addEventListener("click", event => {
  if (event.target === $("#productDialog")) $("#productDialog").close();
});
$("#dialogAdd").addEventListener("click", () => {
  if (selectedProductId !== null) {
    const variantId = $("#dialogVariant").value;
    if (variantId) addToBag(selectedProductId, variantId);
    else {
      const product = products.find(item => String(item.id) === String(selectedProductId));
      if (product) sendWhatsApp("Hello Twinkling Treats! I would like to enquire about " + product.name + ". Please share available sizes and pricing.");
    }
  }
  $("#productDialog").close();
});

$("#openBag").addEventListener("click", openBag);
$("#closeBag").addEventListener("click", closeBag);
$("#drawerBackdrop").addEventListener("click", closeBag);
$("#bagItems").addEventListener("click", event => {
  const quantityButton = event.target.closest("[data-quantity]");
  const removeButton = event.target.closest("[data-remove]");
  if (quantityButton) updateQuantity(quantityButton.dataset.quantity, Number(quantityButton.dataset.delta));
  if (removeButton) {
    bag = bag.filter(item => item.bagKey !== String(removeButton.dataset.remove));
    renderBag();
  }
});
$("#checkoutButton").addEventListener("click", () => { if (!bag.length) return; closeBag(); $("#checkoutForm").hidden=false; $("#checkoutForm").reset(); $("#checkoutReview").hidden=true; $("#checkoutReview").innerHTML=""; $("#checkoutValidation").textContent=""; $("#checkoutDialog").showModal(); });
$("#closeCheckout").addEventListener("click", () => $("#checkoutDialog").close());
$("#checkoutDialog").addEventListener("click", event => { if (event.target === $("#checkoutDialog")) $("#checkoutDialog").close(); });
const checkoutDate=$("#checkoutForm").elements.delivery_date;
const nowLocal=new Date(); checkoutDate.min=[nowLocal.getFullYear(),String(nowLocal.getMonth()+1).padStart(2,"0"),String(nowLocal.getDate()).padStart(2,"0")].join("-");
$("#checkoutForm").addEventListener("submit", async event => {
  event.preventDefault();
  if (!bag.length) return;
  const form = event.currentTarget;
  const data = formValues(form);
  const status = $("#checkoutValidation");
  const button = form.querySelector('button[type="submit"]');
  status.textContent = "Checking delivery availability…";
  button.disabled = true;
  try {
    if (!supabaseClient) throw new Error("Checkout is temporarily unavailable. Please contact us on WhatsApp.");
    if (bag.some(item => !item.variantId || item.unitPricePaise == null)) {
      throw new Error("One or more selected treats need a confirmed size and price. Please contact us for a quotation.");
    }
    const { data: zone, error: zoneError } = await supabaseClient.from("delivery_zones")
      .select("name,delivery_fee_paise").eq("pin_code", data.pin_code.trim())
      .eq("active", true).maybeSingle();
    if (zoneError) throw zoneError;
    if (!zone) throw new Error("Delivery is not currently available for this PIN code.");
    const { data: blackout, error: blackoutError } = await supabaseClient.from("delivery_blackout_dates")
      .select("delivery_date").eq("delivery_date", data.delivery_date)
      .eq("active", true).maybeSingle();
    if (blackoutError) throw blackoutError;
    if (blackout) throw new Error("That date is unavailable. Please choose another delivery date.");

    const subtotal = bag.reduce((sum, item) => sum + Number(item.unitPricePaise) * item.quantity, 0);
    const delivery = Number(zone.delivery_fee_paise) || 0;
    const totalText = formatPrice(subtotal + delivery);
    checkoutDraft = data;
    $("#checkoutReview").hidden = false;
    $("#checkoutReview").innerHTML =
      "<h3>Review your order request</h3>" +
      "<p><strong>Delivery zone:</strong> " + escapeHTML(zone.name) + "</p>" +
      "<p><strong>Delivery fee:</strong> " + formatPrice(delivery) + "</p>" +
      "<p><strong>Estimated total:</strong> " + totalText + "</p>" +
      "<p><strong>Preferred date:</strong> " + escapeHTML(data.delivery_date) + "</p>" +
      "<p>Your order request will be saved for the bakery to review. This does not take payment or confirm the booking.</p>" +
      '<button class="button button-dark full-button" id="placeOrderRequest" type="button">Submit order request</button>';
    $("#placeOrderRequest").addEventListener("click", async () => {
      const placeButton = $("#placeOrderRequest");
      if (!checkoutDraft || !bag.length) return;
      placeButton.disabled = true;
      placeButton.textContent = "Submitting your request…";
      status.textContent = "Creating your order request securely…";
      try {
        const { data: result, error } = await supabaseClient.functions.invoke("create-guest-order", {
          body: {
            ...checkoutDraft,
            coupon_code: checkoutDraft.coupon_code || null,
            items: bag.map(item => ({ variant_id: item.variantId, quantity: item.quantity }))
          }
        });
        if (error) {
          let message = error.message || "Unable to submit your order request.";
          try { const responseBody = await error.context?.json(); if (responseBody?.error) message = responseBody.error; } catch (_) {}
          throw new Error(message);
        }
        if (!result?.ok) throw new Error(result?.error || "Unable to submit your order request.");
        const orderNumber = String(result.order_number);
        const trackingToken = String(result.tracking_token || "");
        $("#checkoutForm").hidden = true;
        $("#checkoutReview").innerHTML =
          "<h3>Thank you — your request is received!</h3>" +
          "<p><strong>Order reference:</strong> " + escapeHTML(orderNumber) + "</p>" +
          "<p><strong>Subtotal:</strong> " + formatPrice(result.subtotal_paise) + "</p>" +
          (Number(result.discount_paise) > 0 ? "<p><strong>Coupon discount:</strong> −" + formatPrice(result.discount_paise) + "</p>" : "") +
          "<p><strong>Delivery fee:</strong> " + formatPrice(result.delivery_fee_paise) + "</p>" +
          "<p><strong>Final estimated total:</strong> " + formatPrice(result.total_paise) + "</p>" +
          "<p>The bakery will review availability and contact you to confirm the order and payment. No payment has been taken.</p>" +
          (trackingToken ? "<p><strong>Private tracking code:</strong><br><code>" + escapeHTML(trackingToken) + "</code></p><p>Please keep this code safe. It is needed to look up your order.</p><p><a href=\"track-order.html\">Open order tracking</a> and enter this code.</p>" : "");
        status.textContent = "Order request submitted successfully.";
        bag = [];
        renderBag();
      } catch (error) {
        console.error("Guest order request failed:", error);
        status.textContent = error.message || "Unable to submit your order request. Please try again.";
        placeButton.disabled = false;
        placeButton.textContent = "Try submitting again";
      }
    });
    status.textContent = "Delivery is available. Please review and submit your order request.";
  } catch (error) {
    status.textContent = error.message || "Unable to check delivery availability.";
    $("#checkoutReview").hidden = true;
  } finally {
    button.disabled = false;
  }
});

$("#customCakeForm").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = formValues(form);
  const details = `Flavour: ${data.flavour || "Help me choose"}; Weight: ${data.weight || "Not decided"}; Design: ${data.details || "To discuss"}`;
  const message = `Hello Twinkling Treats! I'd like to enquire about a custom cake.\n\nName: ${data.name}\nPhone: ${data.phone}\nOccasion: ${data.occasion}\n${details}\nPreferred date: ${data.date || "To discuss"}\n\nPlease contact me to confirm availability and pricing.`;
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    await saveCustomerEnquiry({name:data.name,phone:data.phone,email:data.email||null,enquiry_type:"custom_cake",occasion:data.occasion,preferred_date:data.date||null,details,consent_to_contact:true});
    showToast("Your cake enquiry has been received. We'll be in touch!");
    form.reset();
  } catch (error) {
    console.error("Custom cake enquiry could not be saved:", error);
    showToast("We couldn't save your enquiry online. Opening WhatsApp instead.");
    sendWhatsApp(message);
  } finally {
    button.disabled = false;
  }
});
$("#contactForm").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = formValues(form);
  const isEmail = /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(data.contact.trim());
  const payload = {name:data.name,phone:isEmail ? "" : data.contact.trim(),email:isEmail ? data.contact.trim() : null,enquiry_type:"general",details:`Topic: ${data.topic}\n${data.message}`,consent_to_contact:true};
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    if (isEmail) throw new Error("The current enquiry endpoint requires a phone number.");
    await saveCustomerEnquiry(payload);
    showToast("Thank you! Your enquiry has been received.");
    form.reset();
  } catch (error) {
    console.error("Website enquiry could not be saved:", error);
    showToast("We couldn't save your enquiry online. Opening WhatsApp instead.");
    sendWhatsApp(`Hello Twinkling Treats! Website enquiry:\n\nName: ${data.name}\nContact: ${data.contact}\nTopic: ${data.topic}\nMessage: ${data.message}`);
  } finally {
    button.disabled = false;
  }
});
$("#careerButton").addEventListener("click", () => sendWhatsApp("Hello Twinkling Treats! I am interested in career or collaboration opportunities. Please share more details."));

$("#menuToggle").addEventListener("click", () => {
  const open = $("#navLinks").classList.toggle("open");
  $("#menuToggle").setAttribute("aria-expanded", String(open));
  $("#menuToggle").textContent = open ? "×" : "☰";
});
$("#navLinks").addEventListener("click", event => {
  if (!event.target.closest("a")) return;
  $("#navLinks").classList.remove("open");
  $("#menuToggle").setAttribute("aria-expanded","false");
  $("#menuToggle").textContent = "☰";
});

const today = new Date();
const localToday = new Date(today.getTime() - today.getTimezoneOffset()*60000).toISOString().slice(0,10);
$("#cakeDate").min = localToday;
$("#year").textContent = new Date().getFullYear();
$("#instagramLink").href = INSTAGRAM_URL;
$("#contactInstagram").href = INSTAGRAM_URL;
if (!INSTAGRAM_URL.includes("YOUR_INSTAGRAM")) {
  $("#instagramLink").textContent = "Visit Instagram ↗";
  $("#contactInstagram").textContent = "Visit our Instagram ↗";
}
$("#whatsappFloat").href = whatsappConfigured() ? `https://wa.me/${BUSINESS_WHATSAPP}` : "#contact";
$("#whatsappFloat").addEventListener("click", event => {
  if (!whatsappConfigured()) {
    event.preventDefault();
    showToast("Add your WhatsApp number in script.js to activate chat.");
  }
});

renderProducts();
renderBag();
loadStorefrontCatalogue();


// Display only approved reviews. No private spreadsheet data is exposed.
function escapeReviewText(value) {
  return String(value || "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function loadApprovedTestimonials() {
  const target = document.getElementById("liveReviews");
  const cfg = window.TWINKLING_FEEDBACK_CONFIG || {};
  if (!target || !/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec$/.test(cfg.endpoint || "")) return;
  const cb = "twinklingReviewsCallback";
  const script = document.createElement("script");
  const timeout = setTimeout(() => {
    delete window[cb]; script.remove();
    target.textContent = "Customer reviews are temporarily unavailable.";
  }, 10000);
  window[cb] = (data) => {
    clearTimeout(timeout); delete window[cb]; script.remove();
    const reviews = data && Array.isArray(data.reviews) ? data.reviews : [];
    if (!reviews.length) { target.textContent = "Customer reviews will appear here after approval."; return; }
    target.innerHTML = reviews.slice(0,9).map(r => {
      const rating = Math.max(1, Math.min(5, Math.round(Number(r.rating) || 5)));
      const name = escapeReviewText(r.displayName || "A Twinkling Treats customer");
      const product = escapeReviewText(r.product || "");
      return `<article class="live-review-card"><div class="review-stars" aria-label="${rating} out of 5 stars">${"★".repeat(rating)}</div><blockquote>“${escapeReviewText(r.review)}”</blockquote><div class="review-by">${name}</div>${product ? `<div class="review-product">${product}</div>` : ""}</article>`;
    }).join("");
  };
  script.onerror = () => {clearTimeout(timeout); delete window[cb]; target.textContent="Customer reviews are temporarily unavailable.";};
  script.src = cfg.endpoint + "?action=reviews&callback=" + cb + "&_=" + Date.now();
  document.head.appendChild(script);
}
loadApprovedTestimonials();
