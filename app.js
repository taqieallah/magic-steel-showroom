"use strict";

// Public showroom for Magic Steel restaurant kitchens.
// Reads published entries only and submits quote requests through the
// submit_showroom_request RPC. Prices and internal data never reach here.
const api = "https://ooxtutjkvtyqexhtlyxq.supabase.co/rest/v1/";
const publishableKey = "sb_publishable_FsqhTwD6rmyBzfjFtEND0w_UrNZQaNl";
const storageKey = "magic-steel.showroom.cart.v1";
const maxLines = 50;

// Optional launch settings. Fill the WhatsApp number (international
// format, digits only, e.g. "2010xxxxxxxx") to show a WhatsApp
// confirmation button after a request is received. Fill both Turnstile
// values after deploying supabase/functions/showroom-submit to require
// a CAPTCHA check before submission.
const companyWhatsAppNumber = "201000675600";
const turnstileSiteKey = "";
const showroomSubmitEndpoint = "";
const formStartedAt = Date.now();

// Same display order as kitchenItemCategories in the app.
const categoryOrder = [
  "تبريد", "طهي", "ترابيزات وستاندات", "أحواض", "أرفف", "هود وشفط",
  "غاز", "صرف وأرضيات", "إكسسوارات", "تركيب وخدمات",
  "تجهيزات طبية (CSSD)", "أخرى",
];

const $ = (id) => document.getElementById(id);
let entries = [];
let selected = null;
let selectedCategory = "";
let sending = false;
let toastTimer = null;

let cart;
try {
  cart = JSON.parse(localStorage.getItem(storageKey));
} catch {
  cart = null;
}
if (!cart || !Array.isArray(cart.lines) || typeof cart.id !== "string") {
  cart = { lines: [], id: crypto.randomUUID() };
}
// A cart abandoned for two weeks starts fresh instead of surprising
// the customer with stale lines.
if (cart.savedAt && Date.now() - cart.savedAt > 14 * 24 * 60 * 60 * 1000) {
  cart = { lines: [], id: crypto.randomUUID() };
}

function persist() {
  cart.savedAt = Date.now();
  try {
    localStorage.setItem(storageKey, JSON.stringify(cart));
  } catch {
    // Private browsing may block storage; the cart still works in memory.
  }
}

// Any cart change starts a new request identity, so a resubmit after an
// edit can never be mistaken for the earlier attempt.
function cartChanged() {
  cart.id = crypto.randomUUID();
  persist();
  drawCart();
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

// Arabic-tolerant search key: unifies hamza/taa-marbuta/alef-maqsura
// spellings, drops diacritics and tatweel, and folds Arabic-Indic digits.
function searchKey(value) {
  return String(value ?? "")
    .replace(/[ً-ٰٟـ]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function matchesQuery(item, query) {
  const words = searchKey(query).split(" ").filter(Boolean);
  if (!words.length) return true;
  const haystack = searchKey(
    [item.title, item.category, item.description].filter(Boolean).join(" "),
  );
  return words.every((word) => haystack.includes(word));
}

async function request(path, body) {
  const response = await fetch(api + path, {
    method: body ? "POST" : "GET",
    headers: { apikey: publishableKey, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(
      error.code === "P0001"
        ? error.message
        : "تعذر الاتصال بالمعرض. حاول مرة أخرى.",
    );
  }
  return response.json();
}

function showToast(message) {
  const toast = $("toast");
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.hidden = true;
  }, 3200);
}

// Uploaded gallery images (migration 0014), cover first. Entries from
// before that migration only carry the single cover image_url.
function entryImages(item) {
  const images = Array.isArray(item.showroom_images)
    ? item.showroom_images
        .filter((image) => image && image.public_url)
        .slice()
        .sort((a, b) => {
          if (!!a.is_cover !== !!b.is_cover) return a.is_cover ? -1 : 1;
          return (a.sort_order ?? 0) - (b.sort_order ?? 0);
        })
        .map((image) => ({
          url: image.public_url,
          alt: image.alt_text || item.title || "",
        }))
    : [];
  if (!images.length && item.image_url) {
    images.push({ url: item.image_url, alt: item.title || "" });
  }
  return images;
}

function mediaNode(item, className) {
  const holder = el("span", className);
  const placeholder = el("span", "card-placeholder", "MS");
  placeholder.setAttribute("aria-hidden", "true");
  holder.append(placeholder);
  const cover = entryImages(item)[0];
  if (cover) {
    const img = new Image();
    img.alt = cover.alt;
    img.loading = "lazy";
    img.decoding = "async";
    img.addEventListener("load", () => placeholder.remove());
    img.addEventListener("error", () => img.remove());
    img.src = cover.url;
    holder.append(img);
  }
  if (item.featured) holder.append(el("span", "card-badge", "مميز"));
  return holder;
}

function cardNode(item, isProduct) {
  const card = el("article", "card");

  const media = el("button", "card-media");
  media.type = "button";
  media.setAttribute(
    "aria-label",
    isProduct ? `تفاصيل ${item.title}` : `عرض مشروع ${item.title}`,
  );
  media.append(mediaNode(item, ""));
  media.addEventListener("click", () => openDetail(item, isProduct));
  card.append(media);

  const body = el("div", "card-body");
  if (item.category) body.append(el("p", "card-category", item.category));
  const heading = el("h3");
  const titleButton = el("button", "", item.title);
  titleButton.type = "button";
  titleButton.addEventListener("click", () => openDetail(item, isProduct));
  heading.append(titleButton);
  body.append(heading);
  if (item.description) {
    body.append(el("p", "card-description", item.description));
  }

  const action = el("div", "card-action");
  const button = el(
    "button",
    isProduct ? "btn btn-navy" : "btn btn-navy",
    isProduct ? "اختيار المقاس والكمية" : "شوف تفاصيل المشروع",
  );
  button.type = "button";
  button.addEventListener("click", () => openDetail(item, isProduct));
  action.append(button);
  body.append(action);
  card.append(body);
  return card;
}

function drawChips(products) {
  const present = [...new Set(products.map((p) => p.category).filter(Boolean))];
  present.sort((a, b) => {
    const ai = categoryOrder.indexOf(a);
    const bi = categoryOrder.indexOf(b);
    if (ai !== -1 || bi !== -1) {
      return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
    }
    return a.localeCompare(b, "ar");
  });
  if (selectedCategory && !present.includes(selectedCategory)) {
    selectedCategory = "";
  }
  const chips = $("categoryChips");
  chips.replaceChildren();
  for (const category of ["", ...present]) {
    const chip = el("button", "chip", category || "الكل");
    chip.type = "button";
    chip.setAttribute("aria-pressed", String(category === selectedCategory));
    chip.addEventListener("click", () => {
      selectedCategory = category;
      drawCatalog();
    });
    chips.append(chip);
  }
}

function drawCatalog() {
  const products = entries.filter((item) => item.kind === "product");
  const projects = entries.filter((item) => item.kind === "project");
  drawChips(products);

  const query = $("searchInput").value;
  const visible = products.filter(
    (item) =>
      (!selectedCategory || item.category === selectedCategory) &&
      matchesQuery(item, query),
  );

  const grid = $("productGrid");
  grid.replaceChildren(...visible.map((item) => cardNode(item, true)));
  $("productEmpty").hidden = visible.length > 0;
  if (!visible.length && products.length) {
    $("productEmptyText").textContent =
      "مفيش معدات مطابقة لبحثك. جرّب كلمة تانية أو اختار تصنيف مختلف.";
    $("productEmpty").querySelector("h3").textContent = "لا توجد نتائج";
  }
  $("resultsLine").textContent = products.length
    ? `عرض ${visible.length} من ${products.length} معدة`
    : "";

  const projectGrid = $("projectGrid");
  projectGrid.replaceChildren(...projects.map((item) => cardNode(item, false)));
  $("projectEmpty").hidden = projects.length > 0;
}

function drawSkeletons() {
  for (const id of ["productGrid", "projectGrid"]) {
    const grid = $(id);
    grid.replaceChildren(
      ...Array.from({ length: 4 }, () => el("div", "skeleton")),
    );
  }
}

function openDetail(item, isProduct) {
  selected = isProduct ? item : null;
  const media = $("detailMedia");
  media.replaceChildren(mediaNode(item, ""));
  const images = entryImages(item);
  const thumbs = $("detailThumbs");
  thumbs.replaceChildren();
  thumbs.hidden = images.length < 2;
  images.forEach((image, index) => {
    const thumb = el("button", "dialog-thumb");
    thumb.type = "button";
    thumb.setAttribute("aria-label", `صورة ${index + 1} من ${images.length}`);
    thumb.setAttribute("aria-pressed", String(index === 0));
    const img = new Image();
    img.src = image.url;
    img.alt = "";
    img.loading = "lazy";
    thumb.append(img);
    thumb.addEventListener("click", () => {
      const main = media.querySelector("img");
      if (main) {
        main.src = image.url;
        main.alt = image.alt;
      }
      for (const other of thumbs.children) {
        other.setAttribute("aria-pressed", String(other === thumb));
      }
    });
    thumbs.append(thumb);
  });
  $("detailCategory").textContent = item.category || "";
  $("detailCategory").hidden = !item.category;
  $("detailTitle").textContent = item.title || "";
  $("detailDescription").textContent = item.description || "";
  $("detailDescription").hidden = !item.description;
  $("configureForm").hidden = !isProduct;
  $("configureStatus").textContent = "";
  $("configureForm").reset();
  $("qtyInput").value = "1";
  const dialog = $("detailDialog");
  if (!dialog.open) dialog.showModal();
}

function clampQty(value) {
  const qty = Math.floor(Number(value));
  if (!Number.isFinite(qty)) return null;
  return Math.min(9999, Math.max(1, qty));
}

function drawCart() {
  $("cartCount").textContent = String(cart.lines.length);
  const holder = $("cartItems");
  holder.replaceChildren();
  $("cartEmpty").hidden = cart.lines.length > 0;
  $("submitButton").disabled = sending || cart.lines.length === 0;

  cart.lines.forEach((line, index) => {
    const item = el("article", "cart-item");
    const head = el("div", "cart-item-head");
    head.append(el("h3", "", line.title));
    const remove = el("button", "remove-item", "حذف");
    remove.type = "button";
    remove.addEventListener("click", () => {
      if (sending) return;
      cart.lines.splice(index, 1);
      cartChanged();
    });
    head.append(remove);
    item.append(head);

    const fields = el("div", "cart-fields");
    const qtyLabel = el("label", "", "الكمية");
    const qty = el("input");
    qty.type = "number";
    qty.min = "1";
    qty.max = "9999";
    qty.inputMode = "numeric";
    qty.value = String(line.qty);
    qty.addEventListener("change", () => {
      const value = clampQty(qty.value);
      if (value == null) {
        qty.value = String(line.qty);
        return;
      }
      line.qty = value;
      cartChanged();
    });
    qtyLabel.append(qty);

    const sizeLabel = el("label", "", "المقاس");
    const size = el("input");
    size.type = "text";
    size.maxLength = 120;
    size.placeholder = "مثال: 180x70x90 سم";
    size.value = line.size || "";
    size.addEventListener("change", () => {
      line.size = size.value.trim();
      cartChanged();
    });
    sizeLabel.append(size);

    const specsLabel = el("label", "wide", "مواصفات إضافية");
    const specs = el("input");
    specs.type = "text";
    specs.maxLength = 500;
    specs.placeholder = "أي تفاصيل تانية عن البند ده";
    specs.value = line.specs || "";
    specs.addEventListener("change", () => {
      line.specs = specs.value.trim();
      cartChanged();
    });
    specsLabel.append(specs);

    fields.append(qtyLabel, sizeLabel, specsLabel);
    item.append(fields);
    holder.append(item);
  });
}

function setStatus(id, message, kind) {
  const node = $(id);
  node.textContent = message;
  node.className = `form-status${kind ? " " + kind : ""}`;
}

$("searchInput").addEventListener("input", () => {
  $("clearSearch").hidden = !$("searchInput").value;
  drawCatalog();
});
$("clearSearch").addEventListener("click", () => {
  $("searchInput").value = "";
  $("clearSearch").hidden = true;
  drawCatalog();
  $("searchInput").focus();
});

$("dialogClose").addEventListener("click", () => $("detailDialog").close());
$("detailDialog").addEventListener("click", (event) => {
  // Clicking the backdrop (the dialog element itself) closes it.
  if (event.target === $("detailDialog")) $("detailDialog").close();
});
$("qtyMinus").addEventListener("click", () => {
  $("qtyInput").value = String(clampQty(Number($("qtyInput").value) - 1) ?? 1);
});
$("qtyPlus").addEventListener("click", () => {
  $("qtyInput").value = String(clampQty(Number($("qtyInput").value) + 1) ?? 1);
});

$("configureForm").addEventListener("submit", (event) => {
  event.preventDefault();
  if (sending || !selected) return;
  const qty = clampQty($("qtyInput").value);
  if (qty == null) {
    setStatus("configureStatus", "اكتب كمية صحيحة من 1 لحد 9999.", "error");
    return;
  }
  const size = $("sizeInput").value.trim();
  const specs = $("specsInput").value.trim();
  const existing = cart.lines.find(
    (line) =>
      line.product === selected.id && line.size === size && line.specs === specs,
  );
  if (existing) {
    existing.qty = clampQty(existing.qty + qty);
  } else {
    if (cart.lines.length >= maxLines) {
      setStatus("configureStatus", "الحد الأقصى 50 بندًا للطلب الواحد.", "error");
      return;
    }
    cart.lines.push({
      product: selected.id,
      title: selected.title,
      qty,
      size,
      specs,
    });
  }
  cartChanged();
  $("detailDialog").close();
  setStatus("formStatus", "");
  showToast(`اتضافت «${selected.title}» لطلبك`);
});

// Canonical phone form, mirroring showroom_normalize_phone in
// migration 0015: Egyptian mobiles become 201xxxxxxxxx however the
// customer typed them (01..., +20..., 0020..., Arabic-Indic digits).
function normalizePhone(value) {
  let digits = searchKey(value).replace(/\D/g, "");
  if (digits.startsWith("0020")) digits = digits.slice(2);
  if (/^01\d{9}$/.test(digits)) digits = "20" + digits.slice(1);
  return digits;
}

function validPhone(digits) {
  if (!/^\d{7,15}$/.test(digits)) return false;
  if (/^(\d)\1+$/.test(digits)) return false;
  if (digits.startsWith("20")) return /^201[0125]\d{8}$/.test(digits);
  return true;
}

let turnstileToken = "";
if (turnstileSiteKey && showroomSubmitEndpoint) {
  const script = document.createElement("script");
  script.src =
    "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
  script.async = true;
  script.onload = () => {
    window.turnstile?.render("#turnstileBox", {
      sitekey: turnstileSiteKey,
      callback: (token) => {
        turnstileToken = token;
      },
      "expired-callback": () => {
        turnstileToken = "";
      },
    });
  };
  document.head.append(script);
}

async function submitRequest(payload) {
  // With Turnstile configured, submission goes through the Edge
  // Function that verifies the token server-side first.
  if (turnstileSiteKey && showroomSubmitEndpoint) {
    const response = await fetch(showroomSubmitEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, captcha_token: turnstileToken }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.error || "تعذر إرسال الطلب. حاول مرة أخرى.");
    }
    return data.id;
  }
  try {
    return await request("rpc/submit_showroom_request_v2", payload);
  } catch (error) {
    // Migration 0015 not applied yet: the original RPC still works.
    if (/submit_showroom_request_v2|PGRST202|404/.test(error.message)) {
      return request("rpc/submit_showroom_request", {
        p_id: payload.p_id,
        p_name: payload.p_name,
        p_phone: payload.p_phone,
        p_lines: payload.p_lines,
      });
    }
    throw error;
  }
}

$("copyReference").addEventListener("click", async () => {
  const reference = $("successReference").textContent;
  try {
    await navigator.clipboard.writeText(reference);
    showToast("اتنسخ رقم المرجع");
  } catch {
    showToast(`رقم المرجع: ${reference}`);
  }
});

$("checkoutForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (sending) return;
  if (!cart.lines.length) {
    setStatus("formStatus", "ضيف معدة واحدة على الأقل قبل إرسال الطلب.", "error");
    return;
  }
  const name = $("customerName").value.trim();
  const phone = normalizePhone($("customerPhone").value);
  if (name.length < 2) {
    setStatus("formStatus", "اكتب الاسم عشان نعرف نتواصل مع مين.", "error");
    $("customerName").focus();
    return;
  }
  if (!validPhone(phone)) {
    setStatus(
      "formStatus",
      "اكتب رقم موبايل صحيح نقدر نوصلك عليه، زي 01012345678.",
      "error",
    );
    $("customerPhone").focus();
    return;
  }
  if (turnstileSiteKey && showroomSubmitEndpoint && !turnstileToken) {
    setStatus("formStatus", "كمّل التحقق اللي فوق زرار الإرسال الأول.", "error");
    return;
  }

  const lineCount = cart.lines.length;
  sending = true;
  drawCart();
  setStatus("formStatus", "بنبعت طلبك…");
  try {
    const id = await submitRequest({
      p_id: cart.id,
      p_name: name,
      p_phone: phone,
      p_lines: cart.lines,
      p_honeypot: $("companyWebsite").value,
      p_elapsed_ms: Date.now() - formStartedAt,
      p_source: "showroom",
    });
    cart.lines = [];
    cartChanged();
    $("checkoutForm").reset();
    const reference = String(id).slice(0, 8);
    setStatus("formStatus", "تم استلام طلبك بنجاح. هنتواصل معاك قريب.", "success");
    $("successSummary").textContent =
      `طلبك فيه ${lineCount} ${lineCount === 1 ? "بند" : "بنود"}، ` +
      "وهنراجع المقاسات ونبعت لك عرض السعر على رقمك.";
    $("successReference").textContent = reference;
    const whatsapp = $("whatsappButton");
    if (companyWhatsAppNumber) {
      const text = encodeURIComponent(
        `أهلًا ماجيك ستيل، أنا ${name}. بعت طلب من المعرض ورقم المرجع ${reference}.`,
      );
      whatsapp.href = `https://wa.me/${companyWhatsAppNumber}?text=${text}`;
      whatsapp.hidden = false;
    } else {
      whatsapp.hidden = true;
    }
    $("successPanel").hidden = false;
    showToast("تم استلام طلبك بنجاح");
  } catch (error) {
    setStatus("formStatus", error.message, "error");
  } finally {
    sending = false;
    drawCart();
  }
});

drawCart();
drawSkeletons();
// Extended query (featured/order/gallery) needs migration 0014; until it
// is applied on the server, fall back to the original columns.
request(
  "showroom_entries?select=id,kind,title,description,image_url,category," +
    "featured,sort_order," +
    "showroom_images(public_url,alt_text,sort_order,is_cover)" +
    "&published=eq.true&order=featured.desc,sort_order,title",
)
  .catch(() =>
    request(
      "showroom_entries?select=id,kind,title,description,image_url,category" +
        "&published=eq.true&order=category,title",
    ),
  )
  .then((rows) => {
    entries = Array.isArray(rows) ? rows : [];
    drawCatalog();
  })
  .catch((error) => {
    entries = [];
    drawCatalog();
    $("productEmpty").hidden = false;
    $("productEmpty").querySelector("h3").textContent = "تعذر تحميل المعدات";
    $("productEmptyText").textContent = error.message;
    $("resultsLine").textContent = "";
  });

// Installable customer app (PWA): the same showroom, added to the
// customer's home screen with its own icon and full-screen window.
// No store download; the install button appears only when the
// browser offers installation.
let installPrompt = null;
const installButton = document.getElementById("installButton");
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
  if (installButton) installButton.hidden = false;
});
installButton?.addEventListener("click", async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice.catch(() => null);
  installPrompt = null;
  installButton.hidden = true;
});
window.addEventListener("appinstalled", () => {
  installPrompt = null;
  if (installButton) installButton.hidden = true;
});
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  });
}
