(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(window.location.search);
  const token = String(params.get("token") || "").trim();
  // Remove the bearer link from the address bar and browser history immediately.
  if (window.location.search) window.history.replaceState(null, "", window.location.pathname);
  let rental = null;
  let latestRequest = null;
  let pending = false;
  const money = (value) => Number(value || 0).toLocaleString("pl-PL", { style: "currency", currency: "PLN" });
  const dateTime = (value) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("pl-PL", { timeZone: "Europe/Warsaw" });
  };
  const toLocalInput = (value) => {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return "";
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  };
  const rentalDays = (start, end) => Math.max(1, Math.ceil((end.getTime() - start.getTime()) / 86400000));
  const calculateTotal = (days) => {
    const undiscounted = Math.round(days * Number(rental.daily_price) * 100) / 100;
    const coupon = Number(rental.coupon_discount_percent || 0);
    if (coupon > 0) {
      const discount = Math.round(undiscounted * coupon) / 100;
      return Math.round((undiscounted - discount) * 100) / 100;
    }
    let total = 0;
    for (let day = 1; day <= days; day++) {
      const discount = day === 1 ? 0
        : day === 2 ? Number(rental.day2_discount_percent ?? 10)
        : day === 3 ? Number(rental.day3_discount_percent ?? 20)
        : Number(rental.day4plus_discount_percent ?? 30);
      total += Number(rental.daily_price) * (1 - discount / 100);
    }
    return Math.round((total + Number.EPSILON) * 100) / 100;
  };
  function status(message, kind = "wait") {
    const el = $("ext-status");
    el.className = "ext-alert " + kind;
    el.textContent = message;
  }
  function showPreviousRequest() {
    const el = $("ext-last-result");
    if (!latestRequest || latestRequest.status === "pending") return;
    el.classList.remove("hidden");
    if (latestRequest.status === "rejected") {
      el.className = "ext-alert error";
      el.textContent = "Poprzednia prośba nie została zatwierdzona. Możesz wysłać nową prośbę z innym terminem.";
    } else if (latestRequest.status === "approved") {
      el.className = "ext-alert success";
      el.textContent = "Ostatnia prośba o przedłużenie została zatwierdzona.";
    }
  }
  function updateEstimate() {
    if (!rental) return;
    const end = new Date($("ext-end").value || "");
    const currentEnd = new Date(rental.end_at);
    if (!Number.isFinite(end.getTime()) || end <= currentEnd) {
      $("ext-additional-price").textContent = "—";
      $("ext-price-detail").textContent = "Nowy termin musi być późniejszy niż obecny termin zwrotu.";
      $("ext-submit").disabled = true;
      return;
    }
    const extraDays = rentalDays(currentEnd, end);
    if (extraDays > 90) {
      $("ext-additional-price").textContent = "—";
      $("ext-price-detail").textContent = "Online możesz poprosić o przedłużenie maksymalnie o 90 dób.";
      $("ext-submit").disabled = true;
      return;
    }
    const newDays = rentalDays(new Date(rental.start_at), end);
    const newTotal = Math.max(Number(rental.total_price), calculateTotal(newDays));
    const extra = Math.max(0, Math.round((newTotal - Number(rental.total_price) + Number.EPSILON) * 100) / 100);
    $("ext-additional-price").textContent = money(extra);
    $("ext-price-detail").textContent = "Szacunkowa łączna cena po przedłużeniu: " + money(newTotal) +
      ". Dodatkowy okres: " + extraDays + (extraDays === 1 ? " doba." : " doby.");
    $("ext-submit").disabled = pending;
  }
  async function invoke(body) {
    if (!window.supabase || !window.DIAGRENT_SUPABASE_URL || !window.DIAGRENT_SUPABASE_PUBLISHABLE_KEY) {
      throw new Error("Nie udało się połączyć z systemem DIAGRENT. Odśwież stronę.");
    }
    const db = window.supabase.createClient(window.DIAGRENT_SUPABASE_URL, window.DIAGRENT_SUPABASE_PUBLISHABLE_KEY);
    const { data, error } = await db.functions.invoke("request-rental-extension", { body });
    if (error) {
      const context = error.context;
      if (context && typeof context.json === "function") {
        try {
          const details = await context.json();
          if (details?.error) throw new Error(details.error);
        } catch (parseError) {
          if (parseError instanceof Error && parseError.message !== "Unexpected end of JSON input") throw parseError;
        }
      }
      throw error;
    }
    if (data?.error) throw new Error(data.error);
    return data;
  }
  async function load() {
    if (!token) {
      status("Link do przedłużenia jest nieprawidłowy lub wygasł. Skontaktuj się z DIAGRENT.", "error");
      return;
    }
    try {
      const data = await invoke({ action: "load", token });
      rental = data.rental;
      latestRequest = data.latest_request;
      pending = Boolean(data.pending);
      $("ext-product").textContent = rental.product_name || "Sprzęt DIAGRENT";
      $("ext-current-end").textContent = dateTime(rental.end_at);
      $("ext-current-price").textContent = money(rental.total_price);
      $("ext-current-days").textContent = rental.rental_days + (Number(rental.rental_days) === 1 ? " doba" : " dób");
      const minDate = toLocalInput(rental.end_at);
      $("ext-end").min = minDate;
      const defaultEnd = new Date(new Date(rental.end_at).getTime() + 86400000);
      $("ext-end").value = toLocalInput(defaultEnd);
      $("ext-content").classList.remove("hidden");
      $("ext-status").classList.add("hidden");
      if (pending) {
        $("ext-pending").classList.remove("hidden");
        $("ext-form").classList.add("hidden");
      } else {
        showPreviousRequest();
        updateEstimate();
      }
    } catch (error) {
      status(error?.message || "Nie udało się wczytać danych wynajmu. Skontaktuj się z DIAGRENT.", "error");
    }
  }

  $("ext-end").addEventListener("input", updateEstimate);
  $("ext-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!rental || pending) return;
    const end = new Date($("ext-end").value || "");
    if (!Number.isFinite(end.getTime()) || end <= new Date(rental.end_at)) {
      status("Wybierz prawidłowy termin późniejszy niż obecny.", "error");
      return;
    }
    const button = $("ext-submit");
    button.disabled = true;
    button.textContent = "Wysyłanie prośby…";
    try {
      const result = await invoke({
        action: "request",
        token,
        requested_end_at: end.toISOString(),
        customer_note: $("ext-note").value.trim(),
      });
      pending = true;
      $("ext-form").classList.add("hidden");
      $("ext-pending").classList.remove("hidden");
      $("ext-pending").textContent = result.message || "Prośba została wysłana. Poczekaj na potwierdzenie DIAGRENT.";
      status("Prośba o przedłużenie została wysłana.", "success");
      $("ext-status").classList.remove("hidden");
    } catch (error) {
      status(error?.message || "Nie udało się wysłać prośby. Spróbuj ponownie.", "error");
      button.disabled = false;
      button.textContent = "Wyślij prośbę o przedłużenie";
    }
  });

  load();
})();
