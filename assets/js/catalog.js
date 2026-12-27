(() => {
  const target = document.getElementById("public-products");
  let catalogRenderPromise = null;
  const offerLink = document.querySelector('.hero-actions a[href="#first-product-rent"]');
  if (offerLink && target) {
    offerLink.addEventListener("click", async event => {
      event.preventDefault();
      offerLink.setAttribute("aria-busy", "true");
      try {
        if (catalogRenderPromise) await catalogRenderPromise;
        const firstRentButton = target.querySelector("[data-select-product]");
        if (firstRentButton) {
          firstRentButton.id = "first-product-rent";
          firstRentButton.focus({ preventScroll: true });
          if (window.matchMedia("(max-width: 700px)").matches) {
            const visibleHeight = window.visualViewport?.height || window.innerHeight;
            const bottomGap = 18;
            const buttonBottom = firstRentButton.getBoundingClientRect().bottom;
            const scrollDistance = buttonBottom - (visibleHeight - bottomGap);
            window.scrollBy({ top: scrollDistance, behavior: "smooth" });
          } else {
            firstRentButton.scrollIntoView({ behavior: "smooth", block: "end" });
          }
        } else {
          target.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      } finally {
        offerLink.removeAttribute("aria-busy");
      }
    });
  }
  if (!target || !window.supabase || !window.DIAGRENT_SUPABASE_URL || !window.DIAGRENT_SUPABASE_PUBLISHABLE_KEY) return;
  const db = window.supabase.createClient(window.DIAGRENT_SUPABASE_URL, window.DIAGRENT_SUPABASE_PUBLISHABLE_KEY);
  const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[ch]));
  const money = value => Number(value || 0).toLocaleString("pl-PL") + " zł";
  const slugify = value => String(value || "").toLowerCase().replace(/ł/g, "l").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const productPageUrl = product => "produkt.html?" + new URLSearchParams({ product_id: String(product.id), slug: slugify(product.name) }).toString();
  const splitInfoLines = value => String(value ?? "").split(/\r?\n/).flatMap(line => line.split(/\s+(?=[A-ZĄĆĘŁŃÓŚŹŻ][^:]{1,55}:)/)).map(line => line.trim()).filter(Boolean);
  const renderSelectedProductDescription = (host, product, fallback) => {
    let container = host;
    if (host.tagName === "P") {
      container = document.createElement("div");
      container.dataset.productIntroDescription = "";
      host.replaceWith(container);
    } else {
      container.replaceChildren();
    }

    const shortDescription = String(product?.rental_short_description || "").trim();

    const rentalLines = splitInfoLines(product?.rental_description || "");
    const legacyLines = product?.specifications && typeof product.specifications === "object"
      ? Object.entries(product.specifications).flatMap(([key, value]) => value ? splitInfoLines(key + " — " + value) : splitInfoLines(key))
      : [];
    const lines = rentalLines.length ? rentalLines : legacyLines;

    if (lines.length) {
      const list = document.createElement("ul");
      list.className = "list";
      list.style.cssText = "margin:12px 0 0;padding-left:22px;text-align:left";
      lines.forEach(line => {
        const item = document.createElement("li");
        const separator = line.includes(" — ") ? " — " : line.includes(":") ? ":" : null;
        if (!separator) {
          item.textContent = line;
        } else {
          const index = line.indexOf(separator);
          const label = document.createElement("b");
          label.textContent = line.slice(0, index).trim() + ":";
          item.append(label, document.createTextNode(" " + line.slice(index + separator.length).trim()));
        }
        list.appendChild(item);
      });
      container.appendChild(list);
    }

    if (shortDescription) {
      const paragraph = document.createElement("p");
      paragraph.className = "product-rental-short-description";
      paragraph.textContent = shortDescription;
      paragraph.style.cssText = "margin:12px 0 0;text-align:left;line-height:1.55";
      container.appendChild(paragraph);
    }

    if (!lines.length && !shortDescription) {
      const paragraph = document.createElement("p");
      paragraph.textContent = fallback;
      container.appendChild(paragraph);
    }
  };
  const inquirySection = document.getElementById("zapytanie");
  const hideHomepagePromosForRental = () => {
    const sections = [
      document.getElementById("propozycja-sprzetu"),
      ...document.querySelectorAll(".home-reassurance")
    ].filter(Boolean);
    sections.forEach(section => {
      section.hidden = true;
      section.setAttribute("aria-hidden", "true");
      section.style.setProperty("display", "none", "important");
    });
  };
  const hideInquiry = () => {
    if (!inquirySection) return;
    inquirySection.removeAttribute("data-open");
    inquirySection.hidden = true;
    inquirySection.style.display = "none";
  };
  // Hide the opt-in form on initial load and only reset it when restored
  // from the back-forward cache. A normal pageshow must not override a click.
  hideInquiry();
  window.addEventListener("pageshow", event => {
    if (event.persisted) hideInquiry();
  });

  const vacationBanner = document.getElementById("diagrent-vacation-banner");
  const formatVacationDate = value => {
    const [year, month, day] = String(value || "").slice(0, 10).split("-");
    return day && month ? day + "." + month : "";
  };
  async function renderVacationBanner() {
    if (!vacationBanner) return;
    try {
      const { data, error } = await db.rpc("get_public_diagrent_vacations");
      if (error || !Array.isArray(data) || !data.length) {
        vacationBanner.hidden = true;
        vacationBanner.textContent = "";
        return;
      }
      const periods = data.map(period => {
        const from = formatVacationDate(period.starts_on);
        const to = formatVacationDate(period.ends_on);
        if (!from || !to) return "";
        return from === to ? from : from + "–" + to;
      }).filter(Boolean);
      if (!periods.length) {
        vacationBanner.hidden = true;
        vacationBanner.textContent = "";
        return;
      }
      vacationBanner.textContent = "DIAGRENT będzie nieczynny w dniach " + periods.join(", ") + ".";
      vacationBanner.hidden = false;
    } catch (_) {
      vacationBanner.hidden = true;
      vacationBanner.textContent = "";
    }
  }
  renderVacationBanner();
  window.addEventListener("pageshow", event => {
    if (event.persisted) renderVacationBanner();
  });

  let categories = [];
  async function render() {
    const [{ data, error }, categoryResult] = await Promise.all([
      db.from("products").select("id,name,category,description,rental_short_description,rental_description,specifications,daily_price,deposit,day2_discount_percent,day3_discount_percent,day4plus_discount_percent,weekday_prices,image_path,availability_note,rental_addons").eq("active", true).order("created_at", { ascending: true }),
      db.from("product_categories").select("name,sort_order").order("sort_order").order("name")
    ]);
    if (error) {
      target.innerHTML = '<p class="notice">Nie udało się teraz pobrać oferty. Spróbuj ponownie później lub skontaktuj się telefonicznie.</p>';
      return;
    }
    categories = !categoryResult.error && Array.isArray(categoryResult.data) ? categoryResult.data.map(item => item.name) : [];
    const todayParts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Warsaw", year: "numeric", month: "2-digit", day: "2-digit"
    }).formatToParts(new Date()).reduce((result, part) => {
      if (part.type !== "literal") result[part.type] = part.value;
      return result;
    }, {});
    const todayWarsaw = todayParts.year + "-" + todayParts.month + "-" + todayParts.day;
    // Renderuj katalog niezależnie od sprawdzania ręcznych blokad.
    // Statusy pobieramy jednym, publicznym RPC po wyrenderowaniu kart.
    const normalized = (data || []).map(product => ({
      ...product,
      displayCategory: String(product.category || "").trim() || "Pozostały sprzęt"
    }));
    if (!categories.length) categories = Array.from(new Set(normalized.map(product => product.displayCategory))).sort((a,b) => a.localeCompare(b, "pl"));
    const filter = document.getElementById("catalog-filters");
    const countFor = category => category === "all" ? normalized.length : normalized.filter(product => product.displayCategory === category).length;
    const buttonFor = (category, label) => '<button type="button" class="category-filter' + (category === "all" ? ' is-active' : '') + '" data-category="' + esc(category) + '" aria-pressed="' + (category === "all" ? 'true' : 'false') + '"><span>' + esc(label) + '</span><span class="category-count">' + countFor(category) + '</span></button>';
    if (filter) { const availableCategories = categories.filter(category => countFor(category) > 0); filter.innerHTML = '<div class="category-filter-grid">' + buttonFor("all", "Wszystkie") + availableCategories.map(category => buttonFor(category, category)).join("") + '</div>'; }
    if (!normalized.length) {
      target.innerHTML = '<p class="notice">Obecnie nie ma aktywnych produktów w katalogu. Skontaktuj się z nami, aby zapytać o ofertę.</p>';
      return;
    }
    const availabilityPromise = db.rpc("get_public_manual_product_availability_blocks", {
      p_day: todayWarsaw
    });
    target.innerHTML = normalized.map((product, productIndex) => {
      const specs = splitInfoLines(product.rental_description || "")
        .map(line => {
          const separator = line.includes(" — ") ? " — " : line.includes(":") ? ":" : null;
          if (!separator) return "<li>" + esc(line) + "</li>";
          const index = line.indexOf(separator);
          return "<li><b>" + esc(line.slice(0, index).trim()) + ":</b> " + esc(line.slice(index + separator.length).trim()) + "</li>";
        }).join("");
      const imageUrl = product.image_path
        ? db.storage.from("product-images").getPublicUrl(product.image_path).data.publicUrl
        : "";
      const image = imageUrl
        ? '<img class="product-card-image" src="' + esc(imageUrl) + '" alt="' + esc(product.name) + '" loading="lazy" decoding="async">'
        : '<div class="product-placeholder product-card-image">🔧</div>';
      const imageColumn = '<div class="product-card-visual">' + image +
        (product.unavailableToday ? '<p class="product-unavailable-status product-unavailable-status--card" role="status">Produkt<br>niedostępny</p>' : '') +
        '</div>';
      return '<article class="card product-card" data-product-id="' + esc(product.id) + '">' +
        '<div class="product-card-main">' + imageColumn + '<div class="product-card-content">' +
        '<span class="tag">' + esc(product.displayCategory) + '</span>' +
        '<h2 class="product-card-title"><a href="' + esc(productPageUrl(product)) + '" aria-label="Zobacz szczegóły: ' + esc(product.name) + '">' + esc(product.name) + '</a></h2>' +
        (product.description ? '<p class="product-description-text">' + esc(product.description) + '</p>' : '') +
        '</div></div>' +
        '<div class="product-card-prices">' +
        '<div><div class="eyebrow">Cena wynajmu</div><strong>' + money(product.daily_price) + ' <small>/ doba</small></strong></div>' +
        '<div><div class="eyebrow">Kaucja zwrotna</div><strong>' + money(product.deposit) + '</strong></div></div>' +
        (product.availability_note ? '<p class="notice product-availability">' + esc(product.availability_note) + '</p>' : '') +
        '<button class="btn product-card-button is-availability-pending" type="button" id="' + (productIndex === 0 ? "first-product-rent" : "") + '" data-select-product="' + esc(product.id) + '" disabled aria-disabled="true" title="Sprawdzamy dostępność produktu.">Wynajmij →</button></article>';
    }).join("");
    const requestedProductId = new URLSearchParams(window.location.search).get("product_id");
    if (requestedProductId) {
      const requestedProduct = normalized.find(product => String(product.id) === String(requestedProductId));
      if (requestedProduct && inquirySection) {
        hideHomepagePromosForRental();
        const eyebrow = inquirySection.querySelector(".intro .eyebrow");
        const heading = inquirySection.querySelector(".intro h2");
        const description = inquirySection.querySelector(".intro [data-product-intro-description]") || inquirySection.querySelector(".intro p");
        if (eyebrow) eyebrow.textContent = "Wybrany produkt";
        if (heading) heading.textContent = requestedProduct.name;
        if (description) renderSelectedProductDescription(description, requestedProduct, "Wybierz datę i godzinę odbioru oraz zwrotu, a następnie uzupełnij dane kontaktowe.");
        inquirySection.dataset.open = "true";
        inquirySection.hidden = false;
        inquirySection.style.display = "block";
        const productSelect = document.getElementById("rental-product");
        if (productSelect) {
          productSelect.value = String(requestedProduct.id);
          productSelect.dispatchEvent(new Event("change", { bubbles: true }));
        }
        const rentalForm = document.getElementById("rental-inquiry-form");
        window.setTimeout(() => (rentalForm || inquirySection).scrollIntoView({ behavior: "smooth", block: "start" }), 150);
      }
    }
    if (typeof window.DIAGRENT_TRACK === "function") {
      const seenProducts = new Set();
      const cards = Array.from(target.querySelectorAll("[data-product-id]"));
      if ("IntersectionObserver" in window) {
        const observer = new IntersectionObserver(entries => entries.forEach(entry => {
          if (!entry.isIntersecting) return;
          const card = entry.target, id = card.dataset.productId;
          if (!seenProducts.has(id)) {
            seenProducts.add(id);
            const product = normalized.find(item => String(item.id) === String(id));
            if (product) window.DIAGRENT_TRACK("product_view", { id: product.id, name: product.name });
          }
          observer.unobserve(card);
        }), { threshold: 0.35 });
        cards.forEach(card => observer.observe(card));
      } else {
        normalized.forEach(product => window.DIAGRENT_TRACK("product_view", { id: product.id, name: product.name }));
      }
    }
    const applyFilter = category => {
      normalized.forEach(product => {
        const card = Array.from(target.querySelectorAll("[data-product-id]")).find(item => item.dataset.productId === product.id);
        if (card) card.hidden = category !== "all" && product.displayCategory !== category;
      });
      if (filter) filter.querySelectorAll("[data-category]").forEach(button => {
        const active = button.dataset.category === category;
        button.setAttribute("aria-pressed", String(active));
        button.classList.toggle("is-active", active);
      });
    };
    if (filter) filter.querySelectorAll("[data-category]").forEach(button => button.addEventListener("click", () => applyFilter(button.dataset.category)));

    target.querySelectorAll("[data-select-product]").forEach(button => button.addEventListener("click", () => {
      const select = document.getElementById("rental-product");
      const chosenProduct = normalized.find(item => item.id === button.dataset.selectProduct);
      if (typeof window.DIAGRENT_SET_RENTAL_PRODUCT === "function") {
        window.DIAGRENT_SET_RENTAL_PRODUCT(button.dataset.selectProduct, chosenProduct);
      } else if (select) {
        window.DIAGRENT_SELECTED_PRODUCT_ID = button.dataset.selectProduct;
        select.value = button.dataset.selectProduct;
        select.dispatchEvent(new Event("change", { bubbles: true }));
      }
      const inquirySection = document.getElementById("zapytanie");
      if (inquirySection) {
        hideHomepagePromosForRental();
        const product = normalized.find(item => item.id === button.dataset.selectProduct);
        const eyebrow = inquirySection.querySelector(".intro .eyebrow");
        const heading = inquirySection.querySelector(".intro h2");
        const description = inquirySection.querySelector(".intro [data-product-intro-description]") || inquirySection.querySelector(".intro p");
        if (eyebrow) eyebrow.textContent = "Wybrany produkt";
        if (heading) heading.textContent = product ? product.name : "Wybierz produkt";
        if (description) renderSelectedProductDescription(description, product, "Wybierz termin wynajmu i uzupełnij dane kontaktowe — sprawdzimy dostępność.");
        inquirySection.dataset.open = "true";
        inquirySection.hidden = false;
        inquirySection.style.display = "block";
        requestAnimationFrame(() => inquirySection.scrollIntoView({ behavior: "smooth", block: "start" }));
      }
    }));

    // Karty są już widoczne, ale przyciski pozostają zablokowane do czasu
    // potwierdzenia statusów. Błąd RPC zachowuje dotychczasowe zachowanie:
    // nie oznaczamy produktu jako ręcznie zablokowanego bez potwierdzenia.
    let availabilityResult = null;
    try {
      availabilityResult = await availabilityPromise;
    } catch (_) {
      availabilityResult = null;
    }
    const blockedIds = !availabilityResult?.error && Array.isArray(availabilityResult?.data)
      ? new Set(availabilityResult.data.map(item => String(item.product_id)))
      : new Set();

    normalized.forEach(product => {
      const card = Array.from(target.querySelectorAll("[data-product-id]"))
        .find(item => item.dataset.productId === String(product.id));
      const button = card?.querySelector("[data-select-product]");
      if (!button) return;

      button.classList.remove("is-availability-pending");
      button.removeAttribute("title");

      if (blockedIds.has(String(product.id))) {
        button.classList.add("is-unavailable");
        button.disabled = true;
        button.setAttribute("aria-disabled", "true");
        button.title = "Produkt jest obecnie niedostępny z powodu ręcznej blokady.";

        const visual = card.querySelector(".product-card-visual");
        if (visual && !visual.querySelector(".product-unavailable-status--card")) {
          const status = document.createElement("p");
          status.className = "product-unavailable-status product-unavailable-status--card";
          status.setAttribute("role", "status");
          status.innerHTML = "Produkt<br>niedostępny";
          visual.appendChild(status);
        }
      } else {
        button.disabled = false;
        button.removeAttribute("aria-disabled");
      }
    });
  }
  catalogRenderPromise = render();
})();
