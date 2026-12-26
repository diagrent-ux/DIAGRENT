(() => {
  const cfg = window;
  const rentalForm = document.getElementById("rental-inquiry-form");
  const serviceForm = document.getElementById("service-inquiry-form");
  const suggestionForm = document.getElementById("equipment-suggestion-form");
  const contactForm = document.getElementById("contact-message-form");
  if (!rentalForm && !serviceForm && !suggestionForm && !contactForm) return;

  const message = (id, text, isError = false) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = text;
    el.style.color = isError ? "#a32222" : "#17633a";
    el.style.fontWeight = "700";
  };
  const ready = Boolean(cfg.DIAGRENT_SUPABASE_URL && cfg.DIAGRENT_SUPABASE_PUBLISHABLE_KEY && cfg.DIAGRENT_TURNSTILE_SITE_KEY);
  if (!window.supabase || !ready) {
    const text = "Formularz zostanie aktywowany po uzupełnieniu publicznego klucza Cloudflare Turnstile.";
    if (rentalForm) message("rental-form-message", text, true);
    if (serviceForm) message("service-form-message", text, true);
    if (suggestionForm) message("suggestion-form-message", text, true);
    if (contactForm) message("contact-form-message", text, true);
    return;
  }
  const db = window.supabase.createClient(cfg.DIAGRENT_SUPABASE_URL, cfg.DIAGRENT_SUPABASE_PUBLISHABLE_KEY);
  let rentalWeeklyHours = new Map();
  let rentalWeeklyHoursLoaded = false;
  let rentalWeeklyHoursError = null;
  let minimumBookingLeadHours = 2;
  let rentalBillingGraceHours = 2;
  async function loadRentalWeeklyHours() {
    rentalWeeklyHoursLoaded = false;
    rentalWeeklyHoursError = null;
    const { data, error } = await db.from("rental_weekly_hours").select("day_of_week,is_open,opens_at,closes_at");
    if (error) throw error;
    const { data: leadHours, error: leadError } = await db.rpc("get_public_rental_minimum_lead_hours");
    if (leadError) throw leadError;
    const parsedLeadHours = Number(leadHours);
    if (!Number.isFinite(parsedLeadHours) || parsedLeadHours < 0 || parsedLeadHours > 168) throw new Error("Nieprawidłowa konfiguracja minimalnego wyprzedzenia rezerwacji.");
    minimumBookingLeadHours = parsedLeadHours;
    const { data: billingGraceValue, error: billingGraceError } = await db.rpc("get_public_rental_billing_grace_hours");
    if (billingGraceError) throw billingGraceError;
    const parsedBillingGrace = Number(billingGraceValue ?? 2);
    if (!Number.isFinite(parsedBillingGrace) || parsedBillingGrace < 0 || parsedBillingGrace > 12 || Math.round(parsedBillingGrace * 2) !== parsedBillingGrace * 2) {
      throw new Error("Nieprawidłowa konfiguracja tolerancji rozliczania doby.");
    }
    rentalBillingGraceHours = parsedBillingGrace;
    const rows = data || [];
    const nextHours = new Map(rows.map(row => [Number(row.day_of_week), {
      is_open: Boolean(row.is_open),
      opens_at: String(row.opens_at || "10:00").slice(0, 5),
      closes_at: String(row.closes_at || "21:00").slice(0, 5)
    }]));
    if ([1,2,3,4,5,6,7].some(day => !nextHours.has(day))) {
      throw new Error("Harmonogram nie zawiera ustawień dla wszystkich siedmiu dni tygodnia.");
    }
    rentalWeeklyHours = nextHours;
    rentalWeeklyHoursLoaded = true;
    rentalCalendarPickers.forEach(picker => picker.refresh());
    // Re-render hints if someone changed a date while the schedule was still loading.
    if (start?.value || end?.value) validateRentalTimes();
    calculate();
  }
  const RENTAL_CAPTCHA_TOKEN_TTL = 240000;
  const RENTAL_CAPTCHA_STEPUP_WINDOW = 15 * 60 * 1000;
  const rentalInitialProductId = new URLSearchParams(window.location.search).get("product_id") || null;
  let rentalStepUpRequired = false;
  let rentalCachedCaptcha = null;
  if (rentalInitialProductId) {
    try {
      const stepUpAt = Number(sessionStorage.getItem("diagrent:turnstile:rental-stepup:v1:" + rentalInitialProductId) || 0);
      rentalStepUpRequired = stepUpAt > 0 && Date.now() - stepUpAt < RENTAL_CAPTCHA_STEPUP_WINDOW;
      const expectedMode = rentalStepUpRequired ? "stepup" : "background";
      const stored = JSON.parse(sessionStorage.getItem("diagrent:turnstile:rental-token:v1:" + rentalInitialProductId + ":" + expectedMode) || "null");
      if (stored?.token && stored.mode === expectedMode && Number.isFinite(Number(stored.issuedAt)) && Date.now() - Number(stored.issuedAt) < RENTAL_CAPTCHA_TOKEN_TTL) {
        rentalCachedCaptcha = stored;
      }
    } catch (_) {}
  }
  const storeRentalCaptcha = (productId, mode, token, issuedAt = Date.now()) => {
    if (!productId || !token) return;
    try {
      sessionStorage.setItem("diagrent:turnstile:rental-token:v1:" + productId + ":" + mode, JSON.stringify({ token, mode, issuedAt }));
    } catch (_) {}
  };
  const clearStoredRentalCaptcha = productId => {
    if (!productId) return;
    try {
      sessionStorage.removeItem("diagrent:turnstile:rental-token:v1:" + productId + ":background");
      sessionStorage.removeItem("diagrent:turnstile:rental-token:v1:" + productId + ":stepup");
    } catch (_) {}
  };
  const captchaTokens = {};
  const captchaIssuedAt = {};
  const captchaWidgets = {};
  const captchaWaiters = {};
  const captchaPending = {};
  const captchaReady = {};
  const captchaDiagnostics = {};
  const captchaFailures = {};
  const captchaExecution = {};
  const setCaptchaDiagnostic = (id, stage, details = {}) => {
    captchaDiagnostics[id] = { stage, at: new Date().toISOString(), ...details };
    console.info("[DIAGRENT CAPTCHA]", id, captchaDiagnostics[id]);
  };
  let turnstileReady;
  function waitForTurnstile() {
    if (window.turnstile) return Promise.resolve(window.turnstile);
    if (turnstileReady) return turnstileReady;
    turnstileReady = new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);
        apiScript?.removeEventListener("load", check);
        apiScript?.removeEventListener("error", fail);
        window.removeEventListener("load", check);
        if (error) turnstileReady = null;
        error ? reject(error) : resolve(window.turnstile);
      };
      const check = () => { if (window.turnstile) finish(); };
      const fail = () => finish(new Error("Cloudflare Turnstile nie załadował się poprawnie."));
      const apiScript = document.querySelector('script[src*="challenges.cloudflare.com/turnstile"]');
      const timeout = window.setTimeout(() => finish(new Error("Przekroczono czas oczekiwania na Cloudflare Turnstile.")), 15000);
      apiScript?.addEventListener("load", check);
      apiScript?.addEventListener("error", fail);
      window.addEventListener("load", check);
      check();
    });
    return turnstileReady;
  }
  const resetCaptcha = id => {
    captchaTokens[id] = "";
    captchaIssuedAt[id] = 0;
    if (id === "rental-turnstile") clearStoredRentalCaptcha(rentalInitialProductId);
    if (window.turnstile && captchaWidgets[id] !== undefined) window.turnstile.reset(captchaWidgets[id]);
  };
  function setupCaptcha(form, id, messageId, invisible = false, interactionOnly = false, visible = false) {
    if (id === "rental-turnstile" && rentalCachedCaptcha) {
      captchaTokens[id] = rentalCachedCaptcha.token;
      captchaIssuedAt[id] = Number(rentalCachedCaptcha.issuedAt);
      captchaExecution[id] = rentalCachedCaptcha.mode === "stepup" ? "render" : "execute";
      captchaReady[id] = Promise.resolve(true);
      setCaptchaDiagnostic(id, "restored-product-page-token", { mode: rentalCachedCaptcha.mode, ageMs: Date.now() - captchaIssuedAt[id] });
      return;
    }
    setCaptchaDiagnostic(id, "waiting-for-api", { apiAvailable: Boolean(window.turnstile) });
    const holder = document.createElement("div");
    holder.id = id;
    if (invisible && !interactionOnly && !visible) {
      holder.style.position = "absolute";
      holder.style.width = "1px";
      holder.style.height = "1px";
      holder.style.overflow = "hidden";
      holder.style.opacity = "0";
      holder.setAttribute("aria-hidden", "true");
      form.appendChild(holder);
    } else if (interactionOnly) {
      // Keep the widget available if Cloudflare needs a human interaction.
      // With appearance="interaction-only", it stays hidden during normal background checks.
      holder.style.position = "relative";
      holder.style.width = "100%";
      holder.style.minHeight = "0";
      holder.style.margin = "8px 0";
      holder.style.overflow = "visible";
      form.appendChild(holder);
    } else {
      holder.style.margin = "12px 0";
      const button = form.querySelector('button[type="submit"]');
      button?.parentElement?.insertBefore(holder, button);
    }
    captchaReady[id] = waitForTurnstile().then(turnstile => {
      setCaptchaDiagnostic(id, "rendering-widget", { apiAvailable: true });
      try {
      captchaWidgets[id] = turnstile.render(holder, {
        sitekey: cfg.DIAGRENT_TURNSTILE_SITE_KEY,
        ...(interactionOnly
          ? { size: "normal", execution: "execute", appearance: "interaction-only" }
          : visible ? { size: "normal", execution: "render", appearance: "always" }
          : invisible ? { size: "invisible", execution: "execute" } : { size: "compact", execution: "execute", appearance: "always" }),

        "before-interactive-callback": () => {
          setCaptchaDiagnostic(id, "interaction-required");
          if (interactionOnly) message(messageId, id === "suggestion-turnstile" ? "Dokończ krótką weryfikację Cloudflare, aby wysłać propozycję." : "Dokończ krótką weryfikację Cloudflare, aby zastosować kod.", false);
        },
        "after-interactive-callback": () => setCaptchaDiagnostic(id, "interaction-finished"),
        "timeout-callback": () => {
          setCaptchaDiagnostic(id, "cloudflare-timeout-callback");
          captchaFailures[id] = { type: "timeout" };
          if (captchaWaiters[id]) { captchaWaiters[id](null); delete captchaWaiters[id]; }
          delete captchaPending[id];
        },
        "unsupported-callback": () => {
          setCaptchaDiagnostic(id, "unsupported-browser");
          captchaFailures[id] = { type: "unsupported" };
          if (captchaWaiters[id]) { captchaWaiters[id](null); delete captchaWaiters[id]; }
          delete captchaPending[id];
        },
        callback: token => {
          setCaptchaDiagnostic(id, "token-received", { tokenLength: String(token || "").length });
          delete captchaFailures[id];
          captchaTokens[id] = token;
          captchaIssuedAt[id] = Date.now();
          if (id === "rental-turnstile" && rentalInitialProductId) {
            storeRentalCaptcha(rentalInitialProductId, rentalStepUpRequired ? "stepup" : "background", token, captchaIssuedAt[id]);
          }
          if (captchaWaiters[id]) { captchaWaiters[id](token); delete captchaWaiters[id]; }
          delete captchaPending[id];
        },
        "expired-callback": () => { captchaTokens[id] = ""; captchaIssuedAt[id] = 0; },
        "error-callback": errorCode => {
          const normalizedCode = String(errorCode || "unknown");
          captchaFailures[id] = { type: "cloudflare", code: normalizedCode };
          setCaptchaDiagnostic(id, "cloudflare-error-callback", { errorCode: normalizedCode });
          captchaTokens[id] = "";
          captchaIssuedAt[id] = 0;
          if (captchaWaiters[id]) { captchaWaiters[id](null); delete captchaWaiters[id]; }
          delete captchaPending[id];
          message(messageId, "Weryfikacja antyspamowa nie powiodła się. Spróbuj ponownie.", true);
        }
      });
      captchaExecution[id] = visible ? "render" : "execute";
      setCaptchaDiagnostic(id, "widget-ready", { widgetCreated: captchaWidgets[id] !== undefined, execution: captchaExecution[id] });
      return true;
      } catch (error) {
        setCaptchaDiagnostic(id, "render-threw", { error: String(error?.message || error) });
        throw error;
      }
    }).catch(error => {
      setCaptchaDiagnostic(id, "api-load-failed", { error: String(error?.message || error), apiAvailable: Boolean(window.turnstile), scriptFound: Boolean(document.querySelector("script[src*=challenges.cloudflare.com/turnstile]")) });
      console.error("DIAGRENT Turnstile initialization failed", error);
      // Suggestion CAPTCHA is retried invisibly by its recovery routine.
      // Do not show a stale "refresh the page" error while that retry runs.
      if (id !== "suggestion-turnstile") {
        message(messageId, "Nie udało się załadować zabezpieczenia antyspamowego. Odśwież stronę i spróbuj ponownie.", true);
      }
      return false;
    });
  }
  let suggestionCaptchaWarmupPromise = null;
  function warmSuggestionCaptcha() {
    if (!suggestionForm || suggestionCaptchaWarmupPromise) return suggestionCaptchaWarmupPromise;
    // Use the exact same invisible-token flow and timeout as the working rental form.
    // The longer background window avoids treating slower mobile Turnstile responses as failures.
    suggestionCaptchaWarmupPromise = requestCaptchaToken("suggestion-turnstile", 30000)
      .then(token => {
        if (!token) {
          const diagnostic = captchaDiagnostics["suggestion-turnstile"] || { stage: "no-diagnostic" };
          console.warn("DIAGRENT suggestion CAPTCHA warm-up did not return a token:", diagnostic);
          suggestionCaptchaWarmupPromise = null;
          return false;
        }
        return true;
      })
      .catch(error => {
        console.warn("DIAGRENT suggestion CAPTCHA background warm-up failed:", error);
        suggestionCaptchaWarmupPromise = null;
        return false;
      });
    return suggestionCaptchaWarmupPromise;
  }

  async function requestCaptchaToken(id, timeoutMs = 30000) {
    const fresh = captchaTokens[id] && Date.now() - (captchaIssuedAt[id] || 0) < RENTAL_CAPTCHA_TOKEN_TTL;
    if (fresh) return captchaTokens[id];
    if (captchaPending[id]) return captchaPending[id];

    let readyForCaptcha = await captchaReady[id];
    if ((!readyForCaptcha || !window.turnstile || captchaWidgets[id] === undefined) &&
        id === "rental-turnstile" && rentalForm && rentalInitialProductId && rentalCachedCaptcha) {
      // A token may expire while the customer is filling the form; create a fresh widget on demand.
      rentalCachedCaptcha = null;
      captchaTokens[id] = "";
      captchaIssuedAt[id] = 0;
      setupCaptcha(rentalForm, id, "rental-form-message", !rentalStepUpRequired, false, rentalStepUpRequired);
      readyForCaptcha = await captchaReady[id];
    }
    if (!readyForCaptcha || !window.turnstile || captchaWidgets[id] === undefined) {
      setCaptchaDiagnostic(id, "not-ready-before-execute", { readyForCaptcha, apiAvailable: Boolean(window.turnstile), widgetCreated: captchaWidgets[id] !== undefined });
      return "";
    }

    captchaPending[id] = new Promise(resolve => {
      captchaWaiters[id] = resolve;
      delete captchaFailures[id];
      if (captchaExecution[id] === "render") {
        setCaptchaDiagnostic(id, "waiting-for-visible-verification", { widgetId: String(captchaWidgets[id]) });
        const visibleMessageId = ({
          "rental-turnstile": "rental-form-message",
          "suggestion-turnstile": "suggestion-form-message",
          "service-turnstile": "service-form-message",
          "contact-turnstile": "contact-form-message",
          "coupon-turnstile": "rental-coupon-message"
        })[id] || "rental-coupon-message";
        const visibleMessageText = id === "rental-turnstile"
          ? "Wykonaj krótką weryfikację nad przyciskiem „Wynajmij”, aby wysłać zapytanie."
          : id === "suggestion-turnstile"
            ? "Zaznacz pole Cloudflare nad przyciskiem, aby wysłać propozycję sprzętu."
            : "Dokończ weryfikację, aby kontynuować.";
        message(visibleMessageId, visibleMessageText, false);
        window.setTimeout(() => {
          if (captchaWaiters[id]) {
            captchaFailures[id] = { type: "timeout" };
            setCaptchaDiagnostic(id, "visible-verification-timeout", { waitMs: 120000 });
            delete captchaWaiters[id];
            delete captchaPending[id];
            resolve("");
          }
        }, 120000);
        return;
      }

      setCaptchaDiagnostic(id, "execute-called", { widgetId: String(captchaWidgets[id]) });
      try {
        window.turnstile.execute(captchaWidgets[id]);
      } catch (error) {
        setCaptchaDiagnostic(id, "execute-threw", { error: String(error?.message || error) });
        console.error("DIAGRENT Turnstile execution failed", error);
        delete captchaWaiters[id];
        delete captchaPending[id];
        resolve("");
        return;
      }
      window.setTimeout(() => {
        if (captchaWaiters[id]) {
          captchaFailures[id] = { type: "timeout" };
          setCaptchaDiagnostic(id, "token-timeout", { waitMs: 30000, apiAvailable: Boolean(window.turnstile) });
          delete captchaWaiters[id];
          delete captchaPending[id];
          resolve("");
        }
      }, Math.max(1000, Number(timeoutMs) || 30000));
    });
    return captchaPending[id];
  }
  if (rentalForm) {
    // Normal visitors receive an invisible token; repeat visits to the same product require a visible checkbox.
    setupCaptcha(rentalForm, "rental-turnstile", "rental-form-message", !rentalStepUpRequired, false, rentalStepUpRequired);
  }
  if (serviceForm) setupCaptcha(serviceForm, "service-turnstile", "service-form-message", true);
  if (suggestionForm) {
    // Match the rental form: request an invisible Turnstile token immediately
    // after page initialization, long before the visitor submits the suggestion.
    setupCaptcha(suggestionForm, "suggestion-turnstile", "suggestion-form-message", false, true);
    warmSuggestionCaptcha();
  }
  if (contactForm) setupCaptcha(contactForm, "contact-turnstile", "contact-form-message", true);

  let rentalSubmitting = false;
  let rentalCaptchaPending = false;
  let appliedCoupon = null;
  // Start the invisible token request as soon as the booking page loads, not on the first form interaction.
  let rentalCaptchaWarmupStarted = false;
  if (rentalForm && !rentalStepUpRequired) {
    rentalCaptchaWarmupStarted = true;
    requestCaptchaToken("rental-turnstile").catch(error => {
      console.warn("DIAGRENT CAPTCHA background warm-up failed; it will retry on submit.", error);
    });
  }
  let availabilityCache = null;
  const createRentalSubmissionKey = () => {
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  };
  let rentalSubmissionKey = rentalForm ? createRentalSubmissionKey() : null;
  let products = [];
  let pendingRentalProductId = new URLSearchParams(window.location.search).get("product_id") || null;
  let service = null;
  const productSelect = document.getElementById("rental-product");
  let catalogSelectedProduct = null;
  const selectedProduct = () => {
    // The catalog click is authoritative until the user manually changes the select.
    // This avoids reading the select's stale value while its options are still loading.
    const id = pendingRentalProductId || window.DIAGRENT_SELECTED_PRODUCT_ID || productSelect?.value;
    if (catalogSelectedProduct && String(catalogSelectedProduct.id) === String(id)) {
      const loaded = products.find(p => String(p.id) === String(id));
      return { ...(loaded || {}), ...catalogSelectedProduct };
    }
    return products.find(p => String(p.id) === String(id)) || null;
  };
  async function loadReferenceData() {
    try { await loadRentalWeeklyHours(); } catch (error) { rentalWeeklyHoursError = error; rentalWeeklyHoursLoaded = false; rentalCalendarPickers.forEach(picker => picker.refresh()); console.error("DIAGRENT weekly rental hours could not be loaded", error); }
    let { data: p, error: pe } = await db.from("products").select("id,name,daily_price,deposit,day2_discount_percent,day3_discount_percent,day4plus_discount_percent,weekday_prices,rental_addons").eq("active", true).order("created_at", { ascending: true });
    // Fallback keeps product selection available until the discount migration is applied in Supabase.
    if (pe) {
      const fallback = await db.from("products").select("id,name,daily_price,deposit,rental_addons").eq("active", true).order("created_at", { ascending: true });
      p = fallback.data;
      pe = fallback.error;
    }
    if (!pe) products = (p || []).map(item => ({ day2_discount_percent: 10, day3_discount_percent: 20, day4plus_discount_percent: 30, weekday_prices: {}, ...item }));
    if (productSelect) {
      productSelect.innerHTML = '<option value="">Wybierz produkt</option>' + products.map(item => '<option value="' + item.id + '">' + String(item.name).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch])) + '</option>').join('');
      const requestedProductId = pendingRentalProductId || window.DIAGRENT_SELECTED_PRODUCT_ID;
      if (requestedProductId && products.some(item => String(item.id) === String(requestedProductId))) {
        productSelect.value = String(requestedProductId);
        productSelect.dispatchEvent(new Event("change", { bubbles: true }));
      }
      calculate();
    }
    const { data: s, error: se } = await db.from("services").select("id,name").eq("name", "Pomiary termowizyjne").eq("active", true).maybeSingle();
    if (!se) service = s;
    if (rentalForm && !products.length) message("rental-form-message", "Oferta jest chwilowo niedostępna. Skontaktuj się z nami telefonicznie.", true);
    calculate();
  }
  const start = document.getElementById("rental-start"), end = document.getElementById("rental-end");
  function createRentalHoursMessage(id) {
    const element = document.createElement("p");
    element.id = id;
    element.className = "notice";
    element.setAttribute("role", "status");
    element.setAttribute("aria-live", "polite");
    element.style.cssText = "margin:8px 0 0;padding:9px 11px;font-size:14px;line-height:1.45";
    element.hidden = true;
    return element;
  }
  const pickupHoursMessage = createRentalHoursMessage("rental-pickup-hours-message");
  const returnHoursMessage = createRentalHoursMessage("rental-return-hours-message");
  start?.closest(".field")?.appendChild(pickupHoursMessage);
  end?.closest(".field")?.appendChild(returnHoursMessage);
  const availabilityMessage = document.createElement("p");
  availabilityMessage.id = "rental-availability-message";
  availabilityMessage.className = "notice";
  availabilityMessage.setAttribute("role", "status");
  availabilityMessage.setAttribute("aria-live", "polite");
  end?.closest(".field")?.appendChild(availabilityMessage);
  function unavailableRentalMessage(nextAvailableFrom, unavailableFrom, unavailableUntil) {
    const parseDate = (value) => {
      if (!value) return null;
      const parsed = new Date(value);
      return Number.isFinite(parsed.getTime()) ? parsed : null;
    };
    const from = parseDate(unavailableFrom);
    const unavailableUntilDate = parseDate(unavailableUntil);
    // Availability intervals are half-open: ends_at is the first available instant.
    // When it is exactly midnight, display the previous date as the last blocked day.
    const until = unavailableUntilDate
      ? new Date(unavailableUntilDate.getTime() - 1)
      : null;
    const datePart = (date, includeYear = false) => {
      const day = String(date.getDate()).padStart(2, "0");
      const month = String(date.getMonth() + 1).padStart(2, "0");
      return day + "." + month + (includeYear ? "." + date.getFullYear() : "");
    };
    const sameYear = from && until && from.getFullYear() === until.getFullYear();
    const rangeLabel = from && until
      ? datePart(from, !sameYear) + "–" + datePart(until, !sameYear)
      : null;
    const next = nextAvailableFrom ? new Date(nextAvailableFrom) : null;
    const nextLabel = next && Number.isFinite(next.getTime())
      ? next.toLocaleString("pl-PL", { dateStyle: "long", timeStyle: "short" })
      : null;
    const prefix = "Przepraszamy, wynajem w dniach " + (rangeLabel || "wybranego terminu") + " jest niemożliwy.";
    return prefix + (nextLabel
      ? " Najbliższy możliwy termin: " + nextLabel + "."
      : " Skontaktuj się z nami, aby ustalić najbliższy wolny termin.");
  }
  let availabilityCheckId = 0;
  async function checkRentalAvailability(showAvailable = false) {
    const checkId = ++availabilityCheckId;
    // Do not display a green product-availability result while either chosen
    // date/time is outside the configured weekly opening hours.
    if (!validateRentalTimes()) {
      if (availabilityMessage) availabilityMessage.textContent = "";
      return false;
    }
    const product = selectedProduct();
    if (!product || !start?.value || !end?.value) {
      if (availabilityMessage) availabilityMessage.textContent = "";
      return true;
    }
    const startTime = new Date(start.value), endTime = new Date(end.value);
    if (!Number.isFinite(startTime.getTime()) || !Number.isFinite(endTime.getTime()) || endTime <= startTime) {
      if (availabilityMessage) availabilityMessage.textContent = "";
      return false;
    }
    const from = startTime.toISOString(), until = endTime.toISOString();
    const cacheKey = [product.id, from, until].join("|");
    // This is only a short-lived UI cache. The rental-inquiry Edge Function
    // always checks availability again before inserting, so it cannot bypass booking protection.
    if (availabilityCache?.key === cacheKey && Date.now() - availabilityCache.at < 20000) {
      if (availabilityMessage) {
        availabilityMessage.style.color = availabilityCache.available ? "#17633a" : "#a32222";
        availabilityMessage.textContent = availabilityCache.available
          ? (showAvailable ? "Produkt jest dostępny w tym terminie." : "")
          : availabilityCache.blockedByHour
            ? "Wybrana godzina odbioru lub zwrotu jest zablokowana. Wybierz inną godzinę."
            : unavailableRentalMessage(availabilityCache.nextAvailableFrom, availabilityCache.unavailableFrom, availabilityCache.unavailableUntil);
      }
      return availabilityCache.available;
    }
    if (availabilityMessage) { availabilityMessage.style.color = "#805b00"; availabilityMessage.textContent = "Sprawdzam dostępność wybranego okresu…"; }
    try {
      // Public users must not read private rental inquiries or internal calendar blocks.
      // A SECURITY DEFINER RPC returns only the availability result, not booking/customer data.
      const [dateAvailability, hourAvailability] = await Promise.all([
        db.rpc("check_public_rental_availability", {
          p_product_id: product.id,
          p_from: from,
          p_until: until
        }),
        db.rpc("check_public_rental_hour_availability", {
          p_pickup_at: from,
          p_return_at: until
        })
      ]);
      if (dateAvailability.error) throw dateAvailability.error;
      if (hourAvailability.error) throw hourAvailability.error;
      if (checkId !== availabilityCheckId) return false;
      const unavailableByHour = hourAvailability.data !== true;
      const unavailable = dateAvailability.data !== true || unavailableByHour;
      let nextAvailableFrom = null;
      let unavailableFrom = null;
      let unavailableUntil = null;
      if (unavailable && !unavailableByHour) {
        // This safe public RPC returns only availability, the next free start time,
        // and the actual date interval causing the conflict (without customer details).
        const { data: details, error: detailsError } = await db.rpc("get_public_rental_availability_info", {
          p_product_id: product.id,
          p_from: from,
          p_until: until
        });
        if (!detailsError && details) {
          nextAvailableFrom = details.next_available_from || null;
          unavailableFrom = details.unavailable_from || null;
          unavailableUntil = details.unavailable_until || null;
        } else if (detailsError) console.warn("DIAGRENT could not calculate the unavailable rental dates:", detailsError);
      }
      if (checkId !== availabilityCheckId) return false;
      availabilityCache = { key: cacheKey, at: Date.now(), available: !unavailable, nextAvailableFrom, unavailableFrom, unavailableUntil, blockedByHour: unavailableByHour };
      if (availabilityMessage) {
        availabilityMessage.style.color = unavailable ? "#a32222" : "#17633a";
        availabilityMessage.textContent = unavailable
          ? (unavailableByHour
            ? "Wybrana godzina odbioru lub zwrotu jest zablokowana. Wybierz inną godzinę."
            : unavailableRentalMessage(nextAvailableFrom, unavailableFrom, unavailableUntil))
          : (showAvailable ? "Produkt jest dostępny w tym terminie." : "");
      }
      return !unavailable;
    } catch (error) {
      if (checkId === availabilityCheckId && availabilityMessage) {
        availabilityMessage.style.color = "#a32222";
        availabilityMessage.textContent = "Nie udało się sprawdzić dostępności. Spróbuj ponownie.";
      }
      return false;
    }
  }
  function rentalBillableDays(startValue, endValue) {
    const startMs = startValue.getTime(), endMs = endValue.getTime(), dayMs = 86400000;
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return 0;
    if (!rentalWeeklyHoursLoaded || rentalWeeklyHours.size === 0) {
      return Math.max(1, Math.ceil(((endMs - startMs) - rentalBillingGraceHours * 3600000) / dayMs));
    }

    const dateKeyInWarsaw = value => {
      const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Europe/Warsaw", year: "numeric", month: "2-digit", day: "2-digit"
      }).formatToParts(value);
      const part = type => parts.find(item => item.type === type)?.value || "";
      return part("year") + "-" + part("month") + "-" + part("day");
    };
    const addDaysToKey = (key, days) => {
      const [year, month, day] = key.split("-").map(Number);
      const value = new Date(Date.UTC(year, month - 1, day + days));
      return value.getUTCFullYear() + "-" + String(value.getUTCMonth() + 1).padStart(2, "0") + "-" + String(value.getUTCDate()).padStart(2, "0");
    };
    const weekdayForKey = key => {
      const weekday = new Date(key + "T12:00:00.000Z").getUTCDay();
      return weekday === 0 ? 7 : weekday;
    };
    const warsawLocalTimeToMs = (key, timeValue) => {
      const [hour, minute] = String(timeValue || "").slice(0, 5).split(":").map(Number);
      if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
      const [year, month, day] = key.split("-").map(Number);
      const desiredAsUtc = Date.UTC(year, month - 1, day, hour, minute);
      let candidate = desiredAsUtc;
      for (let attempt = 0; attempt < 4; attempt++) {
        const parts = new Intl.DateTimeFormat("en-GB", {
          timeZone: "Europe/Warsaw", year: "numeric", month: "2-digit", day: "2-digit",
          hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
        }).formatToParts(new Date(candidate));
        const part = type => Number(parts.find(item => item.type === type)?.value);
        const representedAsUtc = Date.UTC(part("year"), part("month") - 1, part("day"), part("hour"), part("minute"), part("second"));
        const adjusted = desiredAsUtc - (representedAsUtc - candidate);
        if (adjusted === candidate) break;
        candidate = adjusted;
      }
      return candidate;
    };
    const nextOpening = fromKey => {
      for (let offset = 0; offset < 7; offset++) {
        const key = addDaysToKey(fromKey, offset);
        const config = rentalWeeklyHours.get(weekdayForKey(key));
        if (!config?.is_open) continue;
        const timestamp = warsawLocalTimeToMs(key, config.opens_at);
        if (timestamp !== null && Number.isFinite(timestamp)) return { dateKey: key, timestamp };
      }
      return null;
    };

    let days = 1, previousOpeningDateKey = "";
    const startDateKey = dateKeyInWarsaw(startValue);
    const maxBoundaries = Math.ceil((endMs - startMs) / dayMs) + 8;
    for (let boundary = 1; boundary <= maxBoundaries; boundary++) {
      let candidateDateKey = addDaysToKey(startDateKey, boundary);
      if (previousOpeningDateKey && candidateDateKey <= previousOpeningDateKey) {
        candidateDateKey = addDaysToKey(previousOpeningDateKey, 1);
      }
      const opening = nextOpening(candidateDateKey);
      let thresholdBase = startMs + boundary * dayMs;
      if (opening) {
        thresholdBase = Math.max(thresholdBase, opening.timestamp);
        previousOpeningDateKey = opening.dateKey;
      }
      if (endMs > thresholdBase + rentalBillingGraceHours * 3600000) days++;
      else break;
    }
    return days;
  }
  const rentalAddonsSection = document.getElementById("rental-addons-section");
  const rentalAddonsList = document.getElementById("rental-addons-list");
  function normalizedRentalAddons(product) {
    if (!Array.isArray(product?.rental_addons)) return [];
    return product.rental_addons.filter(addon =>
      addon && typeof addon === "object" &&
      String(addon.id || "").trim() &&
      String(addon.name || "").trim() &&
      Number.isFinite(Number(addon.unit_price)) &&
      Number(addon.unit_price) >= 0
    ).slice(0, 20);
  }
  function renderRentalAddons(product) {
    if (!rentalAddonsSection || !rentalAddonsList) return;
    if (!product) {
      rentalAddonsSection.hidden = true;
      rentalAddonsSection.dataset.productId = "";
      rentalAddonsList.replaceChildren();
      return;
    }
    const addons = normalizedRentalAddons(product);
    const productId = String(product.id || "");
    if (!addons.length) {
      rentalAddonsSection.hidden = true;
      rentalAddonsSection.dataset.productId = productId;
      rentalAddonsList.replaceChildren();
      return;
    }
    if (rentalAddonsSection.dataset.productId === productId) {
      rentalAddonsSection.hidden = false;
      return;
    }
    rentalAddonsSection.dataset.productId = productId;
    rentalAddonsSection.hidden = false;
    rentalAddonsList.replaceChildren();
    addons.forEach(addon => {
      const card = document.createElement("article");
      card.className = "rental-addon-card";
      const details = document.createElement("div");
      const name = document.createElement("span");
      name.className = "rental-addon-name";
      name.textContent = String(addon.name);
      details.appendChild(name);
      if (String(addon.description || "").trim()) {
        const description = document.createElement("span");
        description.className = "rental-addon-description";
        description.textContent = String(addon.description);
        details.appendChild(description);
      }
      const price = document.createElement("span");
      price.className = "rental-addon-price";
      price.textContent = Number(addon.unit_price).toLocaleString("pl-PL", { maximumFractionDigits: 2 }) + " zł / szt.";
      details.appendChild(price);
      const quantityWrap = document.createElement("div");
      quantityWrap.className = "rental-addon-quantity";
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.id = "rental-addon-quantity-" + String(addon.id).replace(/[^a-zA-Z0-9_-]/g, "-");
      label.htmlFor = input.id;
      label.textContent = "Ilość";
      input.type = "number";
      input.min = "0";
      input.max = "99";
      input.step = "1";
      input.value = "0";
      input.defaultValue = "0";
      input.inputMode = "numeric";
      input.dataset.rentalAddonQuantity = "true";
      input.dataset.addonId = String(addon.id);
      input.setAttribute("aria-label", "Ilość: " + String(addon.name));
      quantityWrap.append(label, input);
      card.append(details, quantityWrap);
      rentalAddonsList.appendChild(card);
    });
  }
  function selectedRentalAddons(product) {
    if (!product || !rentalAddonsList || rentalAddonsSection?.hidden) return [];
    const configured = normalizedRentalAddons(product);
    const configById = new Map(configured.map(addon => [String(addon.id), addon]));
    return Array.from(rentalAddonsList.querySelectorAll("[data-rental-addon-quantity]"))
      .map(input => {
        const addon = configById.get(String(input.dataset.addonId || ""));
        const quantityValue = Number(input.value || 0);
        const quantity = Number.isFinite(quantityValue) ? Math.max(0, Math.min(99, Math.floor(quantityValue))) : 0;
        if (!addon || quantity < 1) return null;
        return { id: String(addon.id), quantity, unit_price: Number(addon.unit_price), total_price: Number((Number(addon.unit_price) * quantity).toFixed(2)) };
      })
      .filter(Boolean);
  }
  rentalAddonsList?.addEventListener("input", event => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || !input.matches("[data-rental-addon-quantity]")) return;
    const value = Number(input.value || 0);
    const quantity = Number.isFinite(value) ? Math.max(0, Math.min(99, Math.floor(value))) : 0;
    if (String(quantity) !== input.value) input.value = String(quantity);
    calculate();
  });
  function calculate() {
    const product = selectedProduct();
    renderRentalAddons(product);
    if (appliedCoupon && String(appliedCoupon.product_id) !== String(product?.id || "")) {
      appliedCoupon = null;
      const couponInput = document.getElementById("rental-coupon-code");
      const couponSection = couponInput?.closest(".field");
      if (couponInput) couponInput.value = "";
      if (couponSection) couponSection.style.display = "";
      const couponMessage = document.getElementById("rental-coupon-message");
      if (couponMessage) couponMessage.textContent = "Wybrano inny produkt. Zastosuj kod rabatowy ponownie.";
    }
    const daysEl = document.getElementById("rental-days");
    const totalEl = document.getElementById("rental-total");
    const depositEl = document.getElementById("rental-deposit");
    const savingsRow = document.getElementById("rental-savings-row");
    const savingsEl = document.getElementById("rental-savings");
    const couponRow = document.getElementById("rental-coupon-savings-row");
    const couponSavingsEl = document.getElementById("rental-coupon-savings");
    const addonsSummaryRow = document.getElementById("rental-addons-summary-row");
    const addonsTotalEl = document.getElementById("rental-addons-total");
    const grandTotalRow = document.getElementById("rental-grand-total-row");
    const grandTotalEl = document.getElementById("rental-grand-total");
    const addonsTotal = selectedRentalAddons(product).reduce((sum, addon) => sum + addon.total_price, 0);
    if (addonsSummaryRow) addonsSummaryRow.style.display = addonsTotal > 0 ? "flex" : "none";
    if (addonsTotalEl) addonsTotalEl.textContent = addonsTotal.toLocaleString("pl-PL", { maximumFractionDigits: 2 }) + " zł";
    if (grandTotalRow && addonsTotal <= 0) grandTotalRow.style.display = "none";
    if (savingsRow) {
      savingsRow.querySelectorAll("*").forEach(node => {
        node.childNodes.forEach(child => {
          if (child.nodeType === Node.TEXT_NODE && child.textContent.includes("Zaoszczędzisz")) {
            child.textContent = child.textContent.replace("Zaoszczędzisz", "Oszczędzasz");
          }
        });
      });
    }
    if (!start || !end || !product) {
      if(daysEl) daysEl.textContent="—";
      if(totalEl) totalEl.textContent="0 zł";
      if(depositEl) depositEl.textContent="0 zł";
      if(savingsRow) savingsRow.style.display="none";
      if(addonsSummaryRow) addonsSummaryRow.style.display="none";
      if(grandTotalRow) grandTotalRow.style.display="none";
      return;
    }
    if(depositEl) depositEl.textContent=Number(product.deposit).toLocaleString("pl-PL")+" zł";
    if (!start.value || !end.value) {
      if(daysEl) daysEl.textContent="—";
      if(totalEl) totalEl.textContent="—";
      if(savingsRow) savingsRow.style.display="none";
      if(grandTotalRow) grandTotalRow.style.display="none";
      return;
    }
    const startDate = new Date(start.value), endDate = new Date(end.value);
    const days = Number.isFinite(startDate.getTime()) && Number.isFinite(endDate.getTime()) && endDate > startDate
      ? rentalBillableDays(startDate, endDate)
      : 0;
    if (daysEl) { const lastTwo = days % 100; const last = days % 10; const unit = lastTwo >= 12 && lastTwo <= 14 ? "dni" : last === 1 ? "dzień" : "dni"; daysEl.textContent = days ? `${days} ${unit}` : "Sprawdź termin"; }
    const dailyPrice = Number(product.daily_price);
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone:"Europe/Warsaw", year:"numeric", month:"2-digit", day:"2-digit" }).formatToParts(startDate);
    const part = type => parts.find(item => item.type === type)?.value || "";
    const [year,month,dayOfMonth] = (part("year")+"-"+part("month")+"-"+part("day")).split("-").map(Number);
    const rates = Array.from({length:days},(_,index)=>{
      const dateKey = new Date(Date.UTC(year,month-1,dayOfMonth+index));
      const weekday = dateKey.getUTCDay() || 7;
      const rate = Number(product.weekday_prices?.[String(weekday)] ?? dailyPrice);
      return Number.isFinite(rate) && rate >= 0 ? rate : dailyPrice;
    });
    const undiscountedTotal = rates.reduce((sum,rate)=>sum+rate,0);
    let total = 0;
    if (appliedCoupon) {
      total = undiscountedTotal;
    } else {
      rates.forEach((rate,index)=>{
        const day=index+1;
        const discount=day===1?0:day===2?Number(product.day2_discount_percent??10):day===3?Number(product.day3_discount_percent??20):Number(product.day4plus_discount_percent??30);
        total+=rate*(1-discount/100);
      });
    }
    const savings = appliedCoupon ? 0 : Math.max(0, undiscountedTotal - total);
    const couponSavings = appliedCoupon ? Number((undiscountedTotal * appliedCoupon.discount_percent / 100).toFixed(2)) : 0;
    total = Math.max(0, total - couponSavings);
    if (couponRow) couponRow.style.display = couponSavings > 0 ? "flex" : "none";
    if (couponSavingsEl) couponSavingsEl.textContent = couponSavings.toLocaleString("pl-PL") + " zł";
    if (totalEl) totalEl.textContent = days ? Number(total.toFixed(2)).toLocaleString("pl-PL") + " zł" : "—";
    if (grandTotalRow) grandTotalRow.style.display = days && addonsTotal > 0 ? "flex" : "none";
    if (grandTotalEl) grandTotalEl.textContent = Number((total + addonsTotal).toFixed(2)).toLocaleString("pl-PL") + " zł";
    if (savingsRow) savingsRow.style.display = days && savings > 0 && !appliedCoupon ? "flex" : "none";
    if (savingsEl) savingsEl.textContent = Number(savings.toFixed(2)).toLocaleString("pl-PL") + " zł";
  }
  // Public setter used by catalog cards: set the product and recalculate synchronously.
  window.DIAGRENT_SET_RENTAL_PRODUCT = (productId, catalogProduct = null) => {
    const id = String(productId || "");
    pendingRentalProductId = id;
    if (catalogProduct && String(catalogProduct.id) === id) {
      catalogSelectedProduct = {
        id,
        name: catalogProduct.name,
        daily_price: Number(catalogProduct.daily_price),
        deposit: Number(catalogProduct.deposit || 0),
        day2_discount_percent: Number(catalogProduct.day2_discount_percent ?? 10),
        day3_discount_percent: Number(catalogProduct.day3_discount_percent ?? 20),
        day4plus_discount_percent: Number(catalogProduct.day4plus_discount_percent ?? 30),
        weekday_prices: catalogProduct.weekday_prices || {},
        rental_addons: Array.isArray(catalogProduct.rental_addons) ? catalogProduct.rental_addons : []
      };
    }
    window.DIAGRENT_SELECTED_PRODUCT_ID = id;
    if (productSelect && Array.from(productSelect.options).some(option => option.value === id)) {
      productSelect.value = id;
    }
    // Calculate from the catalog product even before the reference list finishes loading.
    calculate();

    // Product cards use this setter instead of the hidden select's change event.
    // Load the selected product's blocked rental days as well, so the calendar
    // disables the same dates that the server-side availability check rejects.
    loadRentalBlockedDays(id);
    checkRentalAvailability(true);

    requestAnimationFrame(() => {
      if (productSelect && Array.from(productSelect.options).some(option => option.value === id)) {
        productSelect.value = id;
      }
      calculate();
      checkRentalAvailability(true);
    });
  };
  function rentalTimeMinutes(input) {
    const match = /T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(input?.value || "");
    return match ? Number(match[1]) * 60 + Number(match[2]) : NaN;
  }
  function rentalDayConfig(input) {
    const match = /^(\d{4})-(\d{2})-(\d{2})T/.exec(input?.value || "");
    if (!match) return null;
    // datetime-local stores a wall-clock value. Use its calendar date directly,
    // rather than converting it through UTC or the device's locale.
    const localDate = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12);
    const day = localDate.getDay() || 7;
    return { day, date: localDate, config: rentalWeeklyHours.get(day) || null };
  }
  function timeToMinutes(value) {
    const [hour, minute] = String(value || "").split(":").map(Number);
    return hour * 60 + minute;
  }
  function updateRentalHoursField(input, label, element) {
    if (!input || !input.value) {
      if (input) input.removeAttribute("aria-invalid");
      element.hidden = true;
      element.textContent = "";
      return true;
    }
    if (!rentalWeeklyHoursLoaded) {
      input.setAttribute("aria-invalid", "true");
      element.hidden = false;
      element.style.color = "#a32222";
      element.textContent = "Nie udało się pobrać harmonogramu godzin. Odśwież stronę przed wysłaniem zapytania.";
      return false;
    }
    const selected = rentalDayConfig(input);
    if (!selected || !selected.config) {
      input.setAttribute("aria-invalid", "true");
      element.hidden = false;
      element.style.color = "#a32222";
      element.textContent = "Brak ustawionych godzin dla wybranego dnia. Skontaktuj się z DIAGRENT.";
      return false;
    }
    const { date, config } = selected;
    const weekdayPhrases = [
      "w niedzielę",
      "w poniedziałek",
      "we wtorek",
      "w środę",
      "w czwartek",
      "w piątek",
      "w sobotę"
    ];
    const weekdayPhrase = weekdayPhrases[date.getDay()];
    if (!config.is_open) {
      input.setAttribute("aria-invalid", "true");
      element.hidden = false;
      element.style.color = "#a32222";
      element.textContent = label + " " + weekdayPhrase + " jest niedostępny — tego dnia DIAGRENT jest zamknięty.";
      return false;
    }
    const hoursText = String(config.opens_at).slice(0, 5) + "–" + String(config.closes_at).slice(0, 5);
    const selectedMinutes = rentalTimeMinutes(input);
    const valid = Number.isFinite(selectedMinutes) &&
      selectedMinutes >= timeToMinutes(config.opens_at) &&
      selectedMinutes <= timeToMinutes(config.closes_at);
    input.toggleAttribute("aria-invalid", !valid);
    element.hidden = valid;
    element.style.color = "#a32222";
    element.textContent = valid
      ? ""
      : label + " " + weekdayPhrase + " jest możliwy w godzinach " + hoursText + "."; 
    return valid;
  }
  function validateRentalTimes() {
    let pickupValid = updateRentalHoursField(start, "Odbiór", pickupHoursMessage);
    const returnValid = updateRentalHoursField(end, "Zwrot", returnHoursMessage);
    if (start?.value && minimumBookingLeadHours > 0) {
      const pickupAt = new Date(start.value);
      const earliestAllowed = Date.now() + minimumBookingLeadHours * 3600000;
      if (Number.isFinite(pickupAt.getTime()) && pickupAt.getTime() < earliestAllowed) {
        pickupValid = false;
        start.setAttribute("aria-invalid", "true");
        pickupHoursMessage.hidden = false;
        pickupHoursMessage.style.color = "#a32222";
        pickupHoursMessage.textContent = "Odbiór musi być zaplanowany z wyprzedzeniem co najmniej " + minimumBookingLeadHours + " godz. Wybierz późniejszy termin.";
      }
    }
    return pickupValid && returnValid;
  }
  start?.addEventListener("input", validateRentalTimes);
  end?.addEventListener("input", validateRentalTimes);
  start?.addEventListener("change", () => {
    validateRentalTimes();
    calculate();
    checkRentalAvailability(true);
  });
  end?.addEventListener("change", () => {
    validateRentalTimes();
    calculate();
    checkRentalAvailability(true);
  });
  // Some Android datetime-local pickers dispatch blur/change in a different order.
  start?.addEventListener("blur", validateRentalTimes);
  end?.addEventListener("blur", validateRentalTimes);
  let rentalBlockedDays = new Set();
  let rentalGlobalBlockedDays = new Set();
  let rentalGlobalBlockedDaysLoading = true;
  let rentalGlobalTimeBlocks = [];
  let rentalGlobalTimeBlocksLoading = true;
  let rentalGlobalTimeBlocksError = false;
  let rentalBlockedProductId = null;
  const rentalBusinessDate = () => {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Warsaw", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
    const part = type => parts.find(item => item.type === type)?.value || "00";
    return part("year") + "-" + part("month") + "-" + part("day");
  };
  let rentalBlockedDaysLoading = false;
  async function loadRentalGlobalBlockedDays() {
    rentalGlobalBlockedDaysLoading = true;
    rentalCalendarPickers.forEach(picker => picker.refresh());
    try {
      const from = rentalBusinessDate();
      const untilDate = new Date(from + "T12:00:00");
      untilDate.setMonth(untilDate.getMonth() + 18);
      const until = untilDate.getFullYear() + "-" + String(untilDate.getMonth() + 1).padStart(2, "0") + "-" + String(untilDate.getDate()).padStart(2, "0");
      const { data, error } = await db.rpc("get_public_rental_global_blocked_days", { p_from: from, p_until: until });
      if (error) throw error;
      rentalGlobalBlockedDays = new Set((data || []).map(row => String(row.blocked_day).slice(0, 10)));
    } catch (error) {
      console.error("DIAGRENT global vacation days could not be loaded", error);
      // Keep booking availability protected by the server; do not silently treat global blocks as available.
    } finally {
      rentalGlobalBlockedDaysLoading = false;
      rentalCalendarPickers.forEach(picker => picker.refresh());
    }
  }
  async function loadRentalGlobalTimeBlocks() {
    rentalGlobalTimeBlocksLoading = true;
    rentalGlobalTimeBlocksError = false;
    rentalCalendarPickers.forEach(picker => picker.refresh());
    try {
      const fromDate = new Date(rentalBusinessDate() + "T00:00:00");
      const untilDate = new Date(fromDate.getTime());
      untilDate.setMonth(untilDate.getMonth() + 18);
      const { data, error } = await db.rpc("get_public_rental_global_time_blocks", {
        p_from: fromDate.toISOString(),
        p_until: untilDate.toISOString()
      });
      if (error) throw error;
      rentalGlobalTimeBlocks = (data || []).map(block => ({
        startMs: Date.parse(block.starts_at),
        endMs: Date.parse(block.ends_at)
      })).filter(block => Number.isFinite(block.startMs) && Number.isFinite(block.endMs) && block.endMs > block.startMs);
      availabilityCache = null;
    } catch (error) {
      console.error("DIAGRENT global hourly blocks could not be loaded", error);
      rentalGlobalTimeBlocks = [];
      rentalGlobalTimeBlocksError = true;
    } finally {
      rentalGlobalTimeBlocksLoading = false;
      rentalCalendarPickers.forEach(picker => picker.refresh());
    }
  }
  async function loadRentalBlockedDays(productId) {
    const id = String(productId || "");
    if (!id) {
      rentalBlockedDays = new Set();
      rentalBlockedProductId = null;
      rentalCalendarPickers.forEach(picker => picker.refresh());
      return;
    }
    if (rentalBlockedProductId === id && rentalBlockedDaysLoading) return;
    rentalBlockedProductId = id;
    rentalBlockedDaysLoading = true;
    rentalBlockedDays = new Set();
    rentalCalendarPickers.forEach(picker => picker.refresh());
    try {
      const from = rentalBusinessDate();
      const untilDate = new Date(from + "T12:00:00");
      untilDate.setMonth(untilDate.getMonth() + 18);
      const until = untilDate.getFullYear() + "-" + String(untilDate.getMonth() + 1).padStart(2, "0") + "-" + String(untilDate.getDate()).padStart(2, "0");
      const { data, error } = await db.rpc("get_public_rental_blocked_days", {
        p_product_id: id, p_from: from, p_until: until, p_exclude_inquiry_id: null
      });
      if (error) throw error;
      if (String(selectedProduct()?.id || "") !== id) return;
      rentalBlockedDays = new Set((data || []).map(row => String(row.blocked_day).slice(0, 10)));
    } catch (error) {
      console.error("DIAGRENT blocked rental days could not be loaded", error);
      // The server-side availability check and database trigger remain authoritative.
    } finally {
      if (String(selectedProduct()?.id || "") === id) {
        rentalBlockedDaysLoading = false;
        rentalCalendarPickers.forEach(picker => picker.refresh());
      }
    }
  }
  function createRentalCalendarPicker(input, kind, label) {
    if (!input || input.dataset.calendarPickerReady === "true") return null;
    const field = input.closest(".field");
    if (!field) return null;
    const fieldLabel = field.querySelector('label[for="' + input.id + '"]');
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.id = input.id + "-calendar-trigger";
    trigger.className = "rental-calendar-trigger";
    trigger.setAttribute("aria-haspopup", "dialog");
    trigger.setAttribute("aria-expanded", "false");
    trigger.setAttribute("aria-label", "Wybierz datę i godzinę: " + label);
    trigger.innerHTML = '<span class="rental-calendar-trigger-main"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"></rect><path d="M7.5 3.5v3M16.5 3.5v3M3.5 9.5h17M8 13h.01M12 13h.01M16 13h.01M8 16.5h.01M12 16.5h.01"></path></svg><span data-calendar-trigger-value>Wybierz datę i godzinę</span></span><svg class="rental-calendar-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"></path></svg>';
    input.required = false;
    input.removeAttribute("required");
    input.classList.add("rental-calendar-source");
    input.setAttribute("aria-hidden", "true");
    input.setAttribute("tabindex", "-1");
    input.dataset.calendarPickerReady = "true";
    input.after(trigger);
    if (fieldLabel) fieldLabel.htmlFor = trigger.id;

    const overlay = document.createElement("div");
    overlay.className = "rental-calendar-overlay";
    overlay.hidden = true;
    overlay.innerHTML =
      "<section class='rental-calendar-dialog' role='dialog' aria-modal='true' aria-labelledby='" + input.id + "-calendar-title' tabindex='-1'>" +
      "<header class='rental-calendar-header'><div><h3 id='" + input.id + "-calendar-title'>Wybierz dostępny termin</h3></div><button type='button' class='rental-calendar-close' data-close aria-label='Zamknij kalendarz'>×</button></header>" +
      "<div class='rental-calendar-monthbar'><button type='button' class='rental-calendar-nav' data-prev aria-label='Poprzedni miesiąc'>‹</button><strong data-month></strong><button type='button' class='rental-calendar-nav' data-next aria-label='Następny miesiąc'>›</button></div>" +
      "<div class='rental-calendar-weekdays' aria-hidden='true'><span>Pn</span><span>Wt</span><span>Śr</span><span>Cz</span><span>Pt</span><span>So</span><span>Nd</span></div>" +
      "<div class='rental-calendar-days' data-days></div><div class='rental-calendar-time-area'><div class='rental-calendar-time-heading'><strong>Godzina " + label.toLowerCase() + "</strong></div><div class='rental-calendar-slots' data-slots><p class='rental-calendar-empty'>Najpierw wybierz dzień.</p></div></div>" +
      "<div class='rental-calendar-footer'><button type='button' class='rental-calendar-confirm' data-confirm disabled>Potwierdź termin</button></div></section>";
    document.body.appendChild(overlay);

    const $ = selector => overlay.querySelector(selector);
    const dialog = $(".rental-calendar-dialog"), monthEl = $("[data-month]");
    const daysEl = $("[data-days]"), slotsEl = $("[data-slots]");
    const confirmEl = $("[data-confirm]");
    const prevEl = $("[data-prev]"), nextEl = $("[data-next]");
    const triggerValue = trigger.querySelector("[data-calendar-trigger-value]");
    const dateFormatter = new Intl.DateTimeFormat("pl-PL", { day: "2-digit", month: "long", year: "numeric" });
    let year = new Date().getFullYear(), month = new Date().getMonth();
    let pickedDate = "", pickedTime = "", oldFocus = null, oldOverflow = "";
    const pad = n => String(n).padStart(2, "0");
    const keyOf = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
    const fromKey = key => {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key || "");
      return m ? new Date(+m[1], +m[2] - 1, +m[3], 12) : null;
    };
    const parts = source => {
      const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(source?.value || "");
      return m ? { date: m[1], time: m[2] } : null;
    };
    const configFor = key => {
      const date = fromKey(key);
      return date ? rentalWeeklyHours.get(date.getDay() || 7) || null : null;
    };
    const businessClockFormatter = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Warsaw", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23"
    });
    const businessNow = () => {
      const currentParts = businessClockFormatter.formatToParts(new Date());
      const part = type => currentParts.find(item => item.type === type)?.value || "00";
      return {
        date: part("year") + "-" + part("month") + "-" + part("day"),
        minutes: Number(part("hour")) * 60 + Number(part("minute"))
      };
    };
    const minKey = () => {
      const today = businessNow().date, pickup = kind === "return" ? parts(start) : null;
      return pickup && pickup.date > today ? pickup.date : today;
    };
    const slotsFor = key => {
      const cfg = configFor(key);
      if (!rentalWeeklyHoursLoaded || !cfg?.is_open) return [];
      const from = timeToMinutes(cfg.opens_at), until = timeToMinutes(cfg.closes_at);
      if (!Number.isFinite(from) || !Number.isFinite(until) || until < from) return [];
      if (rentalGlobalBlockedDaysLoading || rentalBlockedDaysLoading || rentalGlobalTimeBlocksLoading || rentalGlobalTimeBlocksError || rentalGlobalBlockedDays.has(key) || rentalBlockedDays.has(key)) return [];
      const pickup = kind === "return" ? parts(start) : null;
      const now = businessNow();
      const result = [];
      for (let n = from; n <= until; n += 30) {
        // Pickup must be scheduled at least the configured number of hours ahead.
        if (kind === "pickup") {
          const candidate = new Date(key + "T" + pad(Math.floor(n / 60)) + ":" + pad(n % 60));
          if (candidate.getTime() < Date.now() + minimumBookingLeadHours * 3600000) continue;
        } else if (key === now.date && n <= now.minutes) continue;
        if (pickup && (key < pickup.date || (key === pickup.date && n <= timeToMinutes(pickup.time)))) continue;
        const candidate = new Date(key + "T" + pad(Math.floor(n / 60)) + ":" + pad(n % 60));
        const candidateMs = candidate.getTime();
        if (rentalGlobalTimeBlocks.some(block => candidateMs >= block.startMs && candidateMs < block.endMs)) continue;
        result.push(pad(Math.floor(n / 60)) + ":" + pad(n % 60));
      }
      return result;
    };
    const hasSelectableSlots = key => {
      const pickup = kind === "return" ? parts(start) : null;
      if (pickup && key <= pickup.date) return false;
      return slotsFor(key).length > 0;
    };
    const ensurePickedDateHasSlots = () => {
      if (!pickedDate || !rentalWeeklyHoursLoaded || rentalBlockedDaysLoading) return false;
      const earliestDate = minKey();
      const baseKey = pickedDate < earliestDate ? earliestDate : pickedDate;
      if (hasSelectableSlots(baseKey)) {
        if (baseKey !== pickedDate) {
          pickedDate = baseKey;
          pickedTime = "";
          const baseDate = fromKey(baseKey);
          year = baseDate.getFullYear();
          month = baseDate.getMonth();
          return true;
        }
        return false;
      }

      const baseDate = fromKey(baseKey);
      if (!baseDate) return false;
      for (let offset = 1; offset <= 730; offset++) {
        const candidate = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate() + offset, 12);
        const candidateKey = keyOf(candidate);
        if (!hasSelectableSlots(candidateKey)) continue;
        pickedDate = candidateKey;
        pickedTime = "";
        year = candidate.getFullYear();
        month = candidate.getMonth();
        return true;
      }
      return false;
    };
    const updateTrigger = () => {
      const current = parts(input);
      if (!current) {
        triggerValue.textContent = "Wybierz datę i godzinę";
        trigger.classList.remove("has-value");
      } else {
        triggerValue.textContent = new Intl.DateTimeFormat("pl-PL", { weekday: "short", day: "2-digit", month: "short", year: "numeric" }).format(fromKey(current.date)) + " · " + current.time;
        trigger.classList.add("has-value");
      }
    };
    function render() {
      // If the initially selected day no longer has any valid pickup/return slots,
      // move the calendar to the next day that does. Re-run after schedule/block data loads.
      ensurePickedDateHasSlots();
      const minMonth = minKey().slice(0, 7) + "-01";
      const first = new Date(year, month, 1, 12);
      const monthKey = keyOf(first);
      prevEl.disabled = monthKey <= minMonth;
      const title = new Intl.DateTimeFormat("pl-PL", { month: "long", year: "numeric" }).format(first);
      monthEl.textContent = title.charAt(0).toLocaleUpperCase("pl-PL") + title.slice(1);
      daysEl.replaceChildren();
      const offset = (first.getDay() + 6) % 7, count = new Date(year, month + 1, 0).getDate();
      for (let i = 0; i < offset; i++) {
        const blank = document.createElement("span"); blank.className = "rental-calendar-day-spacer"; daysEl.appendChild(blank);
      }
      const today = businessNow().date, pickup = kind === "return" ? parts(start) : null;
      for (let d = 1; d <= count; d++) {
        const date = new Date(year, month, d, 12), key = keyOf(date), cfg = configFor(key);
        const globalBlocked = rentalGlobalBlockedDays.has(key);
        const productUnavailable = rentalBlockedDays.has(key);
        const blocked = rentalGlobalBlockedDaysLoading || rentalBlockedDaysLoading || globalBlocked || productUnavailable;
        const closed = (rentalWeeklyHoursLoaded && (!cfg || !cfg.is_open)) || blocked;
        const button = document.createElement("button");
        button.type = "button"; button.className = "rental-calendar-day"; button.textContent = String(d);
        button.setAttribute("aria-label", dateFormatter.format(date));
        button.setAttribute("aria-pressed", String(key === pickedDate));
        if (key === today) button.classList.add("is-today");
        if (key === pickedDate) button.classList.add("is-selected");
        if (globalBlocked || productUnavailable) {
          button.classList.add("is-blocked");
          button.setAttribute("aria-label", dateFormatter.format(date) + ", termin niedostępny");
        } else if (closed) {
          button.classList.add("is-closed");
        }
        button.disabled = !rentalWeeklyHoursLoaded || closed || key < minKey() || !hasSelectableSlots(key);
        button.addEventListener("click", () => { pickedDate = key; if (!slotsFor(key).includes(pickedTime)) pickedTime = ""; render(); });
        daysEl.appendChild(button);
      }
      const remainder = (offset + count) % 7;
      if (remainder) for (let i = remainder; i < 7; i++) {
        const blank = document.createElement("span"); blank.className = "rental-calendar-day-spacer"; daysEl.appendChild(blank);
      }
      slotsEl.replaceChildren();
      let hint = "";
      if (!rentalWeeklyHoursLoaded) hint = rentalWeeklyHoursError ? "Nie udało się pobrać harmonogramu godzin. Odśwież stronę i spróbuj ponownie." : "Wczytywanie godzin obsługi…";
      else if (rentalGlobalTimeBlocksLoading) hint = "Wczytywanie zablokowanych godzin…";
      else if (rentalGlobalTimeBlocksError) hint = "Nie udało się pobrać zablokowanych godzin. Odśwież stronę i spróbuj ponownie.";
      else if (!pickedDate) hint = "Najpierw wybierz dzień w kalendarzu.";
      else if (!configFor(pickedDate)?.is_open) hint = "W tym dniu DIAGRENT jest zamknięty.";
      const times = pickedDate ? slotsFor(pickedDate) : [];
      if (hint || !times.length) {
        const p = document.createElement("p"); p.className = "rental-calendar-empty";
        p.textContent = hint || "Brak dostępnych godzin dla wybranego dnia i terminu.";
        slotsEl.appendChild(p);
      } else {
        for (const time of times) {
          const button = document.createElement("button");
          button.type = "button"; button.className = "rental-calendar-slot"; button.textContent = time;
          button.setAttribute("aria-pressed", String(time === pickedTime));
          if (time === pickedTime) button.classList.add("is-selected");
          button.addEventListener("click", () => { pickedTime = time; render(); });
          slotsEl.appendChild(button);
        }
      }
      const date = fromKey(pickedDate), canConfirm = Boolean(date && pickedTime && slotsFor(pickedDate).includes(pickedTime));
      confirmEl.disabled = !canConfirm;
    }
    const close = () => {
      overlay.hidden = true; trigger.setAttribute("aria-expanded", "false");
      document.body.style.overflow = oldOverflow;
      if (oldFocus?.isConnected) oldFocus.focus();
    };
    const open = () => {
      oldFocus = document.activeElement; oldOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      const current = parts(input), pickup = kind === "return" ? parts(start) : null;
      pickedDate = current?.date || pickup?.date || businessNow().date;
      const date = fromKey(pickedDate); year = date.getFullYear(); month = date.getMonth();
      pickedTime = current && slotsFor(current.date).includes(current.time) ? current.time : "";
      render(); overlay.hidden = false; trigger.setAttribute("aria-expanded", "true"); dialog.focus();
    };
    trigger.addEventListener("click", open);
    overlay.addEventListener("click", event => { if (event.target === overlay) close(); });
    $("[data-close]").addEventListener("click", close);
    prevEl.addEventListener("click", () => { month--; if (month < 0) { month = 11; year--; } render(); });
    nextEl.addEventListener("click", () => { month++; if (month > 11) { month = 0; year++; } render(); });
    confirmEl.addEventListener("click", () => {
      if (!pickedDate || !pickedTime || !slotsFor(pickedDate).includes(pickedTime)) return;
      input.value = pickedDate + "T" + pickedTime; updateTrigger();
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      close();
    });
    overlay.addEventListener("keydown", event => { if (event.key === "Escape") close(); });
    input.addEventListener("change", updateTrigger);
    rentalForm?.addEventListener("reset", () => window.setTimeout(updateTrigger, 0));
    updateTrigger();
    return { open, close, refresh: render, trigger, updateTrigger };
  }
  const rentalCalendarPickers = [];
  const pickupCalendar = createRentalCalendarPicker(start, "pickup", "Odbioru");
  const returnCalendar = createRentalCalendarPicker(end, "return", "Zwrotu");
  if (pickupCalendar) rentalCalendarPickers.push(pickupCalendar);
  if (returnCalendar) rentalCalendarPickers.push(returnCalendar);
  if (selectedProduct()?.id) loadRentalBlockedDays(selectedProduct().id);
  const couponInput = document.getElementById("rental-coupon-code");
  const couponButton = document.getElementById("apply-rental-coupon");
  const couponStatus = document.getElementById("rental-coupon-message");
  if (couponInput && couponButton) {
    setupCaptcha(couponInput.closest("form") || rentalForm || document.body, "coupon-turnstile", "rental-coupon-message", true, true);
  }
  couponButton?.addEventListener("click", async () => {
    const code = String(couponInput?.value || "").trim().toUpperCase();
    const productForCoupon = selectedProduct();
    appliedCoupon = null;
    if (!productForCoupon?.id) { if(couponStatus) couponStatus.textContent = "Najpierw wybierz produkt."; calculate(); return; }
    if (!code) { if(couponStatus) couponStatus.textContent = "Wpisz kod rabatowy."; calculate(); return; }
    if (!/^[A-Z0-9-]{1,24}$/.test(code)) { if(couponStatus) couponStatus.textContent = "Kod jest nieprawidłowy."; calculate(); return; }
    const productId = String(productForCoupon.id);
    couponButton.disabled = true;
    couponButton.textContent = "Sprawdzanie…";
    try {
      // Normal coupon checks do not invoke Cloudflare. The server requests CAPTCHA
      // only after detecting several attempts from the same IP in a short window.
      let { data, error } = await db.functions.invoke("validate-coupon", { body: { code, product_id: productId } });
      if (error) throw error;
      if (data?.captcha_required) {
        resetCaptcha("coupon-turnstile");
        const token = await requestCaptchaToken("coupon-turnstile");
        if (!token) {
          const diag = captchaDiagnostics["coupon-turnstile"] || { stage: "no-diagnostic" };
          console.error("[DIAGRENT] Adaptive coupon CAPTCHA failed", diag);
          throw new Error("Nie udało się uruchomić weryfikacji (" + diag.stage + "). Spróbuj ponownie.");
        }
        ({ data, error } = await db.functions.invoke("validate-coupon", { body: { code, product_id: productId, turnstile_token: token } }));
        if (error) throw error;
      }
      if (!data?.valid) throw new Error(data?.message || "Kod jest nieprawidłowy lub wygasł.");
      if (String(selectedProduct()?.id || "") !== productId) throw new Error("Produkt został zmieniony podczas sprawdzania kodu. Zastosuj kupon ponownie.");
      appliedCoupon = { code, product_id: productId, discount_percent: Number(data.discount_percent) };
      if (couponStatus) couponStatus.textContent = "Kod rabatowy został zastosowany.";
      const couponSection = couponInput?.closest(".field");
      if (couponSection) couponSection.style.display = "none";
    } catch (err) {
      appliedCoupon = null;
      let detail = err?.message || "Nie udało się sprawdzić kodu.";
      let status = err?.context?.status ? " (HTTP " + err.context.status + ")" : "";
      try {
        const response = err?.context;
        if (response && typeof response.json === "function") {
          const body = await response.clone().json();
          if (body?.error) detail = body.error;
          else if (body?.message) detail = body.message;
        }
      } catch (_) {}
      console.error("DIAGRENT coupon validation failed", err);
      if (couponStatus) couponStatus.textContent = detail + status;
    } finally {
      resetCaptcha("coupon-turnstile");
      couponButton.disabled = false;
      couponButton.textContent = "Zastosuj kod";
      calculate();
    }
  });
  couponInput?.addEventListener("input", () => { appliedCoupon = null; const status=document.getElementById("rental-coupon-message"); if(status)status.textContent="Zastosuj kod, aby naliczyć rabat."; calculate(); });
  productSelect?.addEventListener("change", () => {
    // A manual product choice in the form supersedes the last catalog selection.
    pendingRentalProductId = productSelect.value || null;
    window.DIAGRENT_SELECTED_PRODUCT_ID = pendingRentalProductId;
    if (!pendingRentalProductId || String(catalogSelectedProduct?.id) !== String(pendingRentalProductId)) {
      catalogSelectedProduct = null;
    }
    calculate();
    loadRentalBlockedDays(pendingRentalProductId);
    checkRentalAvailability(true);
  });

  rentalForm?.addEventListener("submit", async event => {
    event.preventDefault();
    // Block repeated submit events, including Enter-key and programmatic submissions.
    if (rentalSubmitting || rentalCaptchaPending) return;
    if (!start?.value || !end?.value) {
      message("rental-form-message", "Wybierz datę i godzinę odbioru oraz zwrotu w kalendarzu.", true);
      (!start?.value ? pickupCalendar?.trigger : returnCalendar?.trigger)?.focus();
      return;
    }
    if (!validateRentalTimes()) {
      message("rental-form-message", "Wybierz godziny odbioru i zwrotu zgodne z harmonogramem. Szczegóły są wyświetlone pod polami daty.", true);
      return;
    }
    const product = selectedProduct();
    if (!product) { message("rental-form-message", "Wybierz produkt z aktualnej oferty.", true); return; }

    rentalSubmitting = true;
    rentalCaptchaPending = true;
    rentalForm.setAttribute("aria-busy", "true");
    const button = rentalForm.querySelector('button[type="submit"]');
    if (button) { button.disabled = true; button.textContent = "Weryfikacja…"; }

    try {
      const token = await requestCaptchaToken("rental-turnstile");
      rentalCaptchaPending = false;
      if (!token) {
        const failure = captchaFailures["rental-turnstile"] || {};
        const detail = failure.code
          ? " (kod Cloudflare: " + failure.code + ")"
          : failure.type === "timeout"
            ? " (przekroczono czas weryfikacji)"
            : failure.type === "unsupported"
              ? " (przeglądarka nie obsługuje tej weryfikacji)"
              : "";
        const nextStep = rentalStepUpRequired
          ? " Ukończ dodatkową weryfikację nad przyciskiem „Wynajmij” i spróbuj ponownie."
          : " Spróbuj ponownie; weryfikacja zostanie automatycznie uruchomiona w tle.";
        throw new Error("Cloudflare nie zwrócił tokenu weryfikacyjnego" + detail + "." + nextStep);
      }

      // The Edge Function checks availability immediately before saving.
      // Avoid a second round-trip here; the earlier on-change check is informational only.
      if (button) button.textContent = "Wysyłanie…";
      const data = new FormData(rentalForm);
      const selectedAddons = selectedRentalAddons(product).map(addon => ({ id: addon.id, quantity: addon.quantity }));
      const payload = { submission_key: rentalSubmissionKey, product_id: product.id, notes: String(data.get("notes") || "").trim(), first_name: data.get("first_name"), last_name: data.get("last_name"), phone: data.get("phone"), email: data.get("email"), street: String(data.get("street") || "").trim(), house_number: String(data.get("house_number") || "").trim(), apartment_number: String(data.get("apartment_number") || "").trim(), city: String(data.get("city") || "").trim(), start_at: new Date(data.get("start_at")).toISOString(), end_at: new Date(data.get("end_at")).toISOString(), turnstile_token: token, coupon_code: appliedCoupon?.code || "", selected_addons: selectedAddons };
      const { data: result, error } = await db.functions.invoke("rental-inquiry", { body: payload });
      if (error) throw error;
      message("rental-form-message", result?.message || "Dziękujemy za zapytanie! Wyślemy potwierdzenie jego otrzymania na podany adres e-mail. Jeśli nie otrzymasz wiadomości w ciągu 24 godzin, sprawdź folder SPAM.");
      document.dispatchEvent(new Event("diagrent:rental-success"));
      rentalForm.reset();
      rentalAddonsList?.querySelectorAll("[data-rental-addon-quantity]").forEach(input => { input.value = "0"; });
      rentalSubmissionKey = createRentalSubmissionKey();
      resetCaptcha("rental-turnstile");
      calculate();
    } catch (err) {
      rentalCaptchaPending = false;
      let detail = err?.message || "Nie udało się wysłać zapytania.";
      try {
        const response = err?.context;
        if (response && typeof response.json === "function") {
          const body = await response.clone().json();
          if (body?.next_available_from || body?.unavailable_from || body?.unavailable_until) {
            detail = unavailableRentalMessage(body.next_available_from, body.unavailable_from, body.unavailable_until);
          } else if (body?.error) detail = body.error;
          if (body?.diagnostic) detail += " (" + body.diagnostic + ")";
        }
      } catch (_) {}
      const errorName = err?.name || "Error";
      const cause = err?.cause?.message ? " | przyczyna: " + err.cause.message : "";
      const status = err?.context?.status ? " | HTTP " + err.context.status : "";
      const diagnostic = (errorName + ": " + detail + status + cause).slice(0, 260);
      console.error("DIAGRENT rental inquiry failed", err);
      message("rental-form-message", "Nie udało się wysłać zapytania: " + diagnostic + ". Spróbuj ponownie lub skontaktuj się telefonicznie.", true);
      resetCaptcha("rental-turnstile");
    } finally {
      rentalSubmitting = false;
      rentalCaptchaPending = false;
      rentalForm.removeAttribute("aria-busy");
      if (button) { button.disabled = false; button.textContent = "Wynajmij"; }
    }
  });

  contactForm?.addEventListener("submit", async event => {
    event.preventDefault();
    const button = contactForm.querySelector('button[type="submit"]');
    button.disabled = true; button.textContent = "Weryfikacja…";
    const token = await requestCaptchaToken("contact-turnstile");
    if (!token) { message("contact-form-message", "Nie udało się zweryfikować formularza. Spróbuj ponownie.", true); button.disabled = false; button.textContent = "Wyślij wiadomość →"; return; }
    button.textContent = "Wysyłanie…";
    const data = new FormData(contactForm);
    const payload = { name: String(data.get("name") || "").trim(), email: String(data.get("email") || "").trim(), message: String(data.get("message") || "").trim(), turnstile_token: token };
    try {
      const { data: result, error } = await db.functions.invoke("contact-message", { body: payload });
      if (error) throw error;
      message("contact-form-message", result?.message || "Dziękujemy za wiadomość. Skontaktujemy się z Tobą.");
      contactForm.reset(); resetCaptcha("contact-turnstile");
    } catch (err) {
      message("contact-form-message", err?.message || "Nie udało się wysłać wiadomości. Spróbuj ponownie.", true);
      resetCaptcha("contact-turnstile");
    } finally { button.disabled = false; button.textContent = "Wyślij wiadomość →"; }
  });

  let suggestionSubmitting = false;
  suggestionForm?.addEventListener("submit", async event => {
    event.preventDefault();
    if (suggestionSubmitting) return;
    suggestionSubmitting = true;
    const button = suggestionForm.querySelector('button[type="submit"]');
    button.disabled = true; button.textContent = "Weryfikacja…";
    suggestionForm.setAttribute("aria-busy", "true");
    try {
      // Reuse the background token exactly like the working rental form.
      // If it expired or the first execution timed out, reset and retry once invisibly.
      let token = await requestCaptchaToken("suggestion-turnstile", 30000);
      if (!token) {
        resetCaptcha("suggestion-turnstile");
        token = await requestCaptchaToken("suggestion-turnstile", 30000);
      }
      if (!token) {
        const diagnostic = captchaDiagnostics["suggestion-turnstile"] || {};
        const failure = captchaFailures["suggestion-turnstile"] || {};
        console.error("DIAGRENT suggestion CAPTCHA could not obtain a token", { diagnostic, failure });
        const detail = failure.code ? " (kod Cloudflare: " + failure.code + ")" : diagnostic.stage ? " (" + diagnostic.stage + ")" : "";
        throw new Error("Cloudflare nie zwrócił tokenu weryfikacyjnego" + detail + ". Spróbuj ponownie za chwilę.");
      }
      button.textContent = "Wysyłanie…";
      const data = new FormData(suggestionForm);
      const payload = {
        name: String(data.get("name") || "").trim(),
        email: String(data.get("email") || "").trim(),
        equipment: String(data.get("equipment") || "").trim(),
        details: String(data.get("details") || "").trim(),
        turnstile_token: token
      };
      const { data: result, error } = await db.functions.invoke("equipment-suggestion", { body: payload });
      if (error) throw error;
      message("suggestion-form-message", result?.message || "Dziękujemy za propozycję! Weźmiemy ją pod uwagę przy rozwijaniu oferty.");
      suggestionForm.reset();
      resetCaptcha("suggestion-turnstile");
      suggestionCaptchaWarmupPromise = null;
      window.setTimeout(warmSuggestionCaptcha, 250);
    } catch (err) {
      let detail = err?.message || "Nie udało się wysłać propozycji. Spróbuj ponownie.";
      try {
        const response = err?.context;
        if (response && typeof response.json === "function") {
          const body = await response.clone().json();
          if (body?.error) detail = body.error;
          else if (body?.message) detail = body.message;
        }
      } catch (_) {}
      const status = err?.context?.status ? " (HTTP " + err.context.status + ")" : "";
      console.error("DIAGRENT equipment suggestion failed", err);
      message("suggestion-form-message", detail + status, true);
      resetCaptcha("suggestion-turnstile");
      suggestionCaptchaWarmupPromise = null;
      window.setTimeout(warmSuggestionCaptcha, 250);
    } finally {
      suggestionSubmitting = false;
      suggestionForm.removeAttribute("aria-busy");
      button.disabled = false; button.textContent = "Zaproponuj sprzęt →";
    }
  });

  serviceForm?.addEventListener("submit", async event => {
    event.preventDefault();
    const files = document.getElementById("service-files")?.files || [];
    if (files.length > 5) { message("service-form-message", "Możesz dodać maksymalnie 5 plików.", true); return; }
    for (const file of files) if (file.size > 8 * 1024 * 1024) { message("service-form-message", "Każdy plik może mieć maksymalnie 8 MB.", true); return; }
    const button = serviceForm.querySelector('button[type="submit"]'); button.disabled = true; button.textContent = "Weryfikacja…";
    const token = await requestCaptchaToken("service-turnstile");
    if (!token) { message("service-form-message", "Nie udało się zweryfikować formularza. Spróbuj ponownie.", true); button.disabled = false; button.textContent = "Wyślij zapytanie →"; return; }
    button.textContent = "Wysyłanie…";
    const body = new FormData(serviceForm); body.append("turnstile_token", token); if (service?.id) body.append("service_id", service.id);
    try {
      const { data: result, error } = await db.functions.invoke("service-inquiry", { body });
      if (error) throw error;
      message("service-form-message", result?.message || "Dziękujemy za zgłoszenie! Skontaktujemy się z Tobą.");
      serviceForm.reset(); resetCaptcha("service-turnstile");
    } catch (err) { message("service-form-message", err.message || "Nie udało się wysłać zgłoszenia. Spróbuj ponownie.", true); resetCaptcha("service-turnstile"); }
    finally { button.disabled = false; button.textContent = "Wyślij zapytanie →"; }
  });
  loadRentalGlobalBlockedDays();
  loadRentalGlobalTimeBlocks();
  loadReferenceData();
})();
