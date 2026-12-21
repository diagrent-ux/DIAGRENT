(() => {
  const target = document.getElementById("product-detail");
  if (!target) return;

  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[ch]));
  const money = value => Number(value || 0).toLocaleString("pl-PL") + " zł";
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
            '<a class="btn product-detail-cta" href="' + escapeHtml(bookingUrl) + '">Zapytaj o wynajem →</a>' +
            '<p class="notice product-detail-note">Wysłanie formularza oznacza zapytanie o wynajem. Termin potwierdzimy po kontakcie.</p>' +
          '</div>' +
          '<p class="product-detail-local">DIAGRENT — wynajem sprzętu w Grodzisku Wielkopolskim.</p>' +
        '</aside>' +
      '</div>';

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
