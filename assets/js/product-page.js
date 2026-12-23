(() => {
  const target = document.getElementById("product-detail");
  if (!target) return;

  const RENTAL_TOKEN_TTL = 240000;
  const PRODUCT_REPEAT_WINDOW = 15 * 60 * 1000;
  const paramsAtEntry = new URLSearchParams(window.location.search);
  const productIdAtEntry = paramsAtEntry.get("product_id");
  const tokenStorageKey = (productId, mode) => "diagrent:turnstile:rental-token:v1:" + productId + ":" + mode;
  const stepUpStorageKey = productId => "diagrent:turnstile:rental-stepup:v1:" + productId;
  const visitStorageKey = productId => "diagrent:product-visits:v1:" + productId;

  const readStoredToken = (productId, mode) => {
    try {
      const stored = JSON.parse(sessionStorage.getItem(tokenStorageKey(productId, mode)) || "null");
      if (stored?.token && stored.mode === mode && Number.isFinite(Number(stored.issuedAt)) && Date.now() - Number(stored.issuedAt) < RENTAL_TOKEN_TTL) return stored;
    } catch (_) {}
    return null;
  };
  const saveStoredToken = (productId, mode, token) => {
    if (!productId || !token) return;
    try {
      sessionStorage.setItem(tokenStorageKey(productId, mode), JSON.stringify({ token, mode, issuedAt: Date.now() }));
    } catch (_) {}
  };
  function waitForTurnstile() {
    if (window.turnstile) return Promise.resolve(window.turnstile);
    return new Promise((resolve, reject) => {
      let settled = false;
      const script = document.querySelector('script[src*="challenges.cloudflare.com/turnstile"]');
      const finish = error => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);
        script?.removeEventListener("load", check);
        script?.removeEventListener("error", fail);
        error ? reject(error) : resolve(window.turnstile);
      };
      const check = () => window.turnstile && finish();
      const fail = () => finish(new Error("Turnstile API failed to load"));
      const timeout = window.setTimeout(() => finish(new Error("Turnstile API load timeout")), 15000);
      script?.addEventListener("load", check);
      script?.addEventListener("error", fail);
      window.addEventListener("load", check);
      check();
    });
  }
  function warmRentalCaptchaInBackground(productId) {
    if (!productId || !window.DIAGRENT_TURNSTILE_SITE_KEY || readStoredToken(productId, "background")) return;
    const holder = document.createElement("div");
    holder.id = "product-rental-captcha-background";
    holder.style.cssText = "position:absolute;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none";
    holder.setAttribute("aria-hidden", "true");
    document.body.appendChild(holder);
    waitForTurnstile().then(turnstile => {
      const widgetId = turnstile.render(holder, {
        sitekey: window.DIAGRENT_TURNSTILE_SITE_KEY,
        size: "invisible",
        execution: "execute",
        callback: token => saveStoredToken(productId, "background", token),
        "expired-callback": () => {
          try { sessionStorage.removeItem(tokenStorageKey(productId, "background")); } catch (_) {}
        },
        "error-callback": code => console.warn("[DIAGRENT CAPTCHA] background error", code)
      });
      turnstile.execute(widgetId);
    }).catch(error => console.warn("[DIAGRENT CAPTCHA] background warm-up failed", error));
  }
  function registerProductVisit(productId) {
    const now = Date.now();
    let visits = [];
    try {
      visits = JSON.parse(localStorage.getItem(visitStorageKey(productId)) || "[]");
      if (!Array.isArray(visits)) visits = [];
    } catch (_) { visits = []; }
    visits = visits.filter(time => Number.isFinite(Number(time)) && now - Number(time) >= 0 && now - Number(time) < PRODUCT_REPEAT_WINDOW);
    visits.push(now);
    try { localStorage.setItem(visitStorageKey(productId), JSON.stringify(visits.slice(-8))); } catch (_) {}
    const stepUpRequired = visits.length >= 3;
    try { sessionStorage.setItem(stepUpStorageKey(productId), stepUpRequired ? String(now) : "0"); } catch (_) {}
    return stepUpRequired;
  }
  function renderProductStepUp(productId) {
    if (readStoredToken(productId, "stepup") || !window.DIAGRENT_TURNSTILE_SITE_KEY) return;
    const holder = document.getElementById("product-rental-stepup");
    if (!holder || holder.dataset.initialized === "true") return;
    holder.dataset.initialized = "true";
    waitForTurnstile().then(turnstile => {
      turnstile.render(holder, {
        sitekey: window.DIAGRENT_TURNSTILE_SITE_KEY,
        size: "normal",
        execution: "render",
        appearance: "always",
        callback: token => {
          saveStoredToken(productId, "stepup", token);
          const note = holder.querySelector("[data-captcha-note]");
          if (note) note.textContent = "Weryfikacja zakończona. Możesz przejść do formularza wynajmu.";
        },
        "expired-callback": () => {
          try { sessionStorage.removeItem(tokenStorageKey(productId, "stepup")); } catch (_) {}
        },
        "error-callback": code => {
          console.warn("[DIAGRENT CAPTCHA] step-up error", code);
          const note = holder.querySelector("[data-captcha-note]");
          if (note) note.textContent = "Nie udało się przeprowadzić weryfikacji. Odśwież stronę i spróbuj ponownie.";
        }
      });
    }).catch(error => console.warn("[DIAGRENT CAPTCHA] step-up widget failed", error));
  }

  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[ch]));
  const money = value => Number(value || 0).toLocaleString("pl-PL") + " zł";
  const todayInWarsaw = () => {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Warsaw", year: "numeric", month: "2-digit", day: "2-digit"
    }).formatToParts(new Date()).reduce((result, part) => {
      if (part.type !== "literal") result[part.type] = part.value;
      return result;
    }, {});
    return parts.year + "-" + parts.month + "-" + parts.day;
  };
  const slugify = value => String(value || "").toLowerCase()
    .replace(/ł/g, "l")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const splitLines = value => String(value ?? "").split(/\r?\n/)
    .flatMap(line => line.split(/\s+(?=[A-ZĄĆĘŁŃÓŚŹŻ][^:]{1,55}:)/))
    .map(line => line.trim())
    .filter(Boolean);
  const setMeta = (selector, value, attribute = "content") => {
    const element = document.querySelector(selector);
    if (element) element.setAttribute(attribute, value);
  };
  const setRobots = value => setMeta('meta[name="robots"]', value);
  const setCanonicalUrl = value => {
    let element = document.querySelector('link[rel="canonical"]');
    if (!element) {
      element = document.createElement("link");
      element.setAttribute("rel", "canonical");
      document.head.appendChild(element);
    }
    element.setAttribute("href", value);
  };

  function showError(message) {
    setRobots("noindex,nofollow");
    document.title = "Produkt niedostępny | DIAGRENT";
    target.innerHTML = '<div class="card product-detail-error"><h1>Nie znaleziono produktu</h1><p>' +
      escapeHtml(message) + '</p><a class="btn" href="katalog.html">Wróć do katalogu →</a></div>';
  }

  function detailLines(product) {
    const rentalLines = splitLines(product.rental_description || "");
    if (rentalLines.length) return rentalLines;
    const specs = product.specifications;
    if (!specs || typeof specs !== "object" || Array.isArray(specs)) return [];
    return Object.entries(specs).flatMap(([key, value]) => {
      if (value === null || value === undefined || value === "") return [];
      const formatted = typeof value === "object" ? JSON.stringify(value) : String(value);
      return splitLines(key + " — " + formatted);
    });
  }

  function renderDetails(lines) {
    if (!lines.length) return '<p class="notice">Szczegółowe parametry tego urządzenia można uzyskać, kontaktując się z DIAGRENT.</p>';
    return '<ul class="list product-detail-list">' + lines.map(line => {
      const separator = line.includes(" — ") ? " — " : line.includes(":") ? ":" : null;
      if (!separator) return "<li>" + escapeHtml(line) + "</li>";
      const index = line.indexOf(separator);
      return "<li><b>" + escapeHtml(line.slice(0, index).trim()) + ":</b> " +
        escapeHtml(line.slice(index + separator.length).trim()) + "</li>";
    }).join("") + "</ul>";
  }

  async function loadProduct() {
    const params = new URLSearchParams(window.location.search);
    const productId = params.get("product_id");
    if (!productId) {
      showError("Ten adres nie zawiera identyfikatora produktu. Wybierz urządzenie z katalogu.");
      return;
    }
    if (!window.supabase || !window.DIAGRENT_SUPABASE_URL || !window.DIAGRENT_SUPABASE_PUBLISHABLE_KEY) {
      showError("Nie udało się uruchomić karty produktu. Spróbuj ponownie później.");
      return;
    }

    const db = window.supabase.createClient(window.DIAGRENT_SUPABASE_URL, window.DIAGRENT_SUPABASE_PUBLISHABLE_KEY);
    const { data: product, error } = await db.from("products")
      .select("id,name,category,description,rental_description,specifications,daily_price,deposit,image_path,availability_note")
      .eq("id", productId)
      .eq("active", true)
      .maybeSingle();

    if (error || !product) {
      showError("Ten produkt może być już niedostępny. Sprawdź aktualną ofertę w katalogu.");
      return;
    }

    let unavailableToday = false;
    try {
      const today = todayInWarsaw();
      const { data: blockedDays, error: availabilityError } = await db.rpc("get_public_rental_blocked_days", {
        p_product_id: product.id,
        p_from: today,
        p_until: today
      });
      unavailableToday = !availabilityError && Array.isArray(blockedDays) && blockedDays.length > 0;
    } catch (_) {
      // Availability status is informative; never prevent the product page from loading.
    }

    const stepUpRequired = registerProductVisit(product.id);
    // Regular visits start the invisible token request immediately; repeat visits use the visible step-up instead.
    if (!stepUpRequired) warmRentalCaptchaInBackground(product.id);
    const showStepUp = stepUpRequired && !readStoredToken(product.id, "stepup");
    const imageUrl = product.image_path
      ? db.storage.from("product-images").getPublicUrl(product.image_path).data.publicUrl
      : "";
    const slug = slugify(product.name);
    const canonicalUrl = "https://diagrent.pl/produkt.html?product_id=" +
      encodeURIComponent(product.id) + "&slug=" + encodeURIComponent(slug);
    const title = "Wynajem " + product.name + " w Grodzisku Wielkopolskim | DIAGRENT";
    const description = ("Wynajem " + product.name +
      " w Grodzisku Wielkopolskim. Sprawdź cenę, kaucję, opis i specyfikację. Zapytaj o termin w DIAGRENT.")
      .slice(0, 160);

    document.title = title;
    setRobots("index,follow");
    setMeta('meta[name="description"]', description);
    setMeta('meta[property="og:title"]', title);
    setMeta('meta[property="og:description"]', description);
    setMeta('meta[property="og:url"]', canonicalUrl);
    setMeta('meta[name="twitter:title"]', title);
    setMeta('meta[name="twitter:description"]', description);
    if (imageUrl) {
      setMeta('meta[property="og:image"]', imageUrl);
      setMeta('meta[name="twitter:image"]', imageUrl);
    }
    setCanonicalUrl(canonicalUrl);

    const bookingUrl = "katalog.html?product_id=" + encodeURIComponent(product.id) + "#zapytanie";
    const lines = detailLines(product);
    const descriptionHtml = product.description
      ? '<p class="product-detail-description">' + escapeHtml(product.description) + '</p>'
      : '<p class="product-detail-description">Wynajem urządzenia w DIAGRENT. Skontaktuj się z nami, aby sprawdzić dostępność terminu i warunki najmu.</p>';
    const imageHtml = imageUrl
      ? '<img src="' + escapeHtml(imageUrl) + '" alt="' + escapeHtml(product.name) + '" loading="eager" fetchpriority="high" decoding="async">'
      : '<div class="product-detail-image-placeholder" role="img" aria-label="Brak zdjęcia produktu">Zdjęcie produktu niedostępne</div>';
    const categoryHtml = product.category
      ? '<span class="tag">' + escapeHtml(product.category) + '</span>'
      : "";
    const availabilityHtml = product.availability_note
      ? '<p class="notice product-detail-availability">' + escapeHtml(product.availability_note) + '</p>'
      : "";

    target.innerHTML =
      '<div class="product-detail-heading">' + categoryHtml +
        '<h1>' + escapeHtml(product.name) + '</h1>' +
        (unavailableToday ? '<p class="product-unavailable-status" role="status">● Produkt niedostępny</p>' : '') +
        '<p>Wynajem sprzętu w Grodzisku Wielkopolskim i okolicach.</p>' +
      '</div>' +
      '<div class="product-detail-grid">' +
        '<div class="product-detail-main">' +
          '<div class="product-detail-media">' + imageHtml + '</div>' +
          '<section class="card product-detail-panel"><h2>Opis urządzenia</h2>' + descriptionHtml + '</section>' +
          '<section class="card product-detail-panel"><h2>Specyfikacja i cechy</h2>' + renderDetails(lines) + '</section>' +
        '</div>' +
        '<aside class="product-detail-aside">' +
          '<div class="card product-detail-price-card">' +
            '<span class="eyebrow">Cena wynajmu</span>' +
            '<strong class="product-detail-price">' + money(product.daily_price) + ' <small>/ doba</small></strong>' +
            '<div class="product-detail-deposit"><span>Kaucja zwrotna</span><strong>' + money(product.deposit) + '</strong></div>' +
            availabilityHtml +
            (showStepUp ? '<div class="product-security-check" style="margin:12px 0"><p class="notice" data-captcha-note>Ze względu na kilka wejść na ten produkt prosimy o dodatkową, krótką weryfikację bezpieczeństwa.</p><div id="product-rental-stepup"></div></div>' : '') +
            '<a class="btn product-detail-cta" href="' + escapeHtml(bookingUrl) + '">Zapytaj o wynajem →</a>' +
            '<p class="notice product-detail-note">Wysłanie formularza oznacza zapytanie o wynajem. Termin potwierdzimy po kontakcie.</p>' +
          '</div>' +
          '<p class="product-detail-local">DIAGRENT — wynajem sprzętu w Grodzisku Wielkopolskim.</p>' +
        '</aside>' +
      '</div>';

    if (showStepUp) renderProductStepUp(product.id);

    const breadcrumb = document.getElementById("product-breadcrumb-current");
    if (breadcrumb) breadcrumb.textContent = product.name;

    const structuredData = {
      "@context": "https://schema.org",
      "@type": "Product",
      "@id": canonicalUrl + "#product",
      "url": canonicalUrl,
      "name": product.name,
      "description": ([product.description, ...lines].filter(Boolean).join(" ").slice(0, 1000) || ("Wynajem " + product.name + " w Grodzisku Wielkopolskim.")),
      "category": product.category || "Sprzęt do wynajmu",
      ...(imageUrl ? { "image": [imageUrl] } : {})
    };
    const breadcrumbData = {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      "itemListElement": [
        { "@type": "ListItem", "position": 1, "name": "Strona główna", "item": "https://diagrent.pl/" },
        { "@type": "ListItem", "position": 2, "name": "Katalog produktów", "item": "https://diagrent.pl/katalog.html" },
        { "@type": "ListItem", "position": 3, "name": product.name, "item": canonicalUrl }
      ]
    };
    const structuredDataElement = document.getElementById("product-structured-data");
    if (structuredDataElement) structuredDataElement.textContent = JSON.stringify([structuredData, breadcrumbData]).replace(/</g, "\\u003c");

    const desiredUrl = new URL(canonicalUrl);
    if (window.location.href !== desiredUrl.href) {
      window.history.replaceState({}, "", desiredUrl.pathname + desiredUrl.search);
    }
  }

  loadProduct().catch(() => showError("Wystąpił problem podczas pobierania danych. Spróbuj ponownie później."));
})();
