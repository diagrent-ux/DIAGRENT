(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]);
  const money = (value) => Number(value || 0).toLocaleString("pl-PL", { style: "currency", currency: "PLN" });
  const dateTime = (value) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("pl-PL", { timeZone: "Europe/Warsaw" });
  };
  let requests = [];
  let rentals = new Map();
  let modal = null;
  let button = null;
  let notice = null;

  function showNotice(message, error = false) {
    if (!notice) {
      notice = document.createElement("div");
      notice.id = "extension-admin-notice";
      notice.style.cssText = "position:fixed;right:18px;bottom:18px;z-index:50000;max-width:min(440px,calc(100vw - 36px));padding:13px 16px;border-radius:10px;box-shadow:0 10px 35px #29231c25;font-weight:700;font-size:13px";
      document.body.appendChild(notice);
    }
    notice.textContent = message;
    notice.style.background = error ? "#fff0ed" : "#edf7ef";
    notice.style.color = error ? "#9e3327" : "#27633b";
    notice.style.display = "block";
    window.clearTimeout(notice._timer);
    notice._timer = window.setTimeout(() => { notice.style.display = "none"; }, 6000);
  }

  function ensureModal() {
    if (modal) return;
    const style = document.createElement("style");
    style.textContent = `
      #extension-admin-modal{position:fixed;inset:0;z-index:40000;display:flex;align-items:center;justify-content:center;padding:14px}
      #extension-admin-modal.hidden{display:none!important}
      #extension-admin-modal .ext-backdrop{position:absolute;inset:0;background:#17171799}
      #extension-admin-modal .ext-dialog{position:relative;width:min(900px,100%);max-height:92vh;overflow:auto;background:#fff;border-radius:16px;padding:22px;box-shadow:0 20px 70px #0004}
      #extension-admin-modal .ext-modal-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px}
      #extension-admin-modal .ext-request{border:1px solid #e8e1d8;border-radius:12px;padding:16px;margin:12px 0;background:#fff}
      #extension-admin-modal .ext-request h3{margin:0 0 6px;font-size:17px}
      #extension-admin-modal .ext-request p{margin:5px 0;color:#625b53;font-size:13px}
      #extension-admin-modal .ext-request-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:12px 0}
      #extension-admin-modal .ext-request-grid>div{background:#f8f5f0;padding:10px;border-radius:8px;min-width:0}
      #extension-admin-modal .ext-request-grid small{display:block;color:#716b64;font-size:11px}
      #extension-admin-modal .ext-request-grid b{display:block;font-size:13px;overflow-wrap:anywhere}
      #extension-admin-modal .ext-admin-note{width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid #ded7cf;border-radius:8px;font:inherit;min-height:54px;margin:8px 0}
      #extension-admin-modal .ext-request-actions{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end}
      #extension-admin-modal .ext-empty{padding:24px;text-align:center;border:1px dashed #ded7cf;border-radius:10px;color:#716b64}
      #extension-admin-modal .ext-muted{color:#716b64;font-size:12px}
      @media(max-width:620px){#extension-admin-modal .ext-dialog{padding:14px;max-height:96vh}#extension-admin-modal .ext-request-grid{grid-template-columns:repeat(2,minmax(0,1fr))}#extension-admin-modal .ext-modal-head{align-items:center}}
    `;
    document.head.appendChild(style);
    modal = document.createElement("div");
    modal.id = "extension-admin-modal";
    modal.className = "hidden";
    modal.innerHTML = '<div class="ext-backdrop" data-ext-close></div><section class="ext-dialog" role="dialog" aria-modal="true" aria-labelledby="ext-admin-title"><div class="ext-modal-head"><div><div style="font-size:11px;font-weight:900;letter-spacing:1.3px;color:#a06a43">DIAGRENT / OBSŁUGA</div><h2 id="ext-admin-title" style="margin:3px 0 8px">Prośby o przedłużenie</h2><p class="ext-muted">Wybierz decyzję po sprawdzeniu dostępności, ceny i planowanego kolejnego wynajmu.</p></div><button class="btn secondary" type="button" data-ext-close>Zamknij</button></div><div id="ext-admin-list"><div class="ext-empty">Wczytywanie…</div></div></section>';
    document.body.appendChild(modal);
    modal.addEventListener("click", (event) => {
      if (event.target.closest("[data-ext-close]")) closeModal();
      const action = event.target.closest("[data-ext-action]");
      if (action) review(action.dataset.extAction, action.dataset.requestId);
    });
  }

  function closeModal() { modal?.classList.add("hidden"); }

  async function loadRequests() {
    const db = window.diagrentSupabase;
    if (!db) throw new Error("Nie znaleziono połączenia z bazą DIAGRENT.");
    const { data, error } = await db.from("rental_extension_requests")
      .select("id,rental_id,base_end_at,requested_end_at,additional_days,base_total_price,proposed_total_price,additional_price,customer_note,created_at,status")
      .eq("status", "pending")
      .order("created_at", { ascending: true });
    if (error) throw error;
    requests = data || [];
    rentals = new Map();
    const ids = [...new Set(requests.map((item) => item.rental_id).filter(Boolean))];
    if (ids.length) {
      const { data: rentalRows, error: rentalError } = await db.from("rental_inquiries")
        .select("id,first_name,last_name,email,phone,start_at,end_at,total_price,status,products(name)")
        .in("id", ids);
      if (rentalError) throw rentalError;
      for (const row of rentalRows || []) rentals.set(String(row.id), row);
    }
    renderList();
    updateButton();
  }

  function renderList() {
    const container = $("ext-admin-list");
    if (!container) return;
    if (!requests.length) {
      container.innerHTML = '<div class="ext-empty">Nie ma oczekujących próśb o przedłużenie.</div>';
      return;
    }
    container.innerHTML = requests.map((request) => {
      const rental = rentals.get(String(request.rental_id));
      const customer = rental ? [rental.first_name, rental.last_name].filter(Boolean).join(" ") : "Nie znaleziono klienta";
      const product = rental?.products?.name || "Sprzęt DIAGRENT";
      const stale = !rental || rental.status !== "confirmed" || new Date(rental.end_at).getTime() !== new Date(request.base_end_at).getTime() || Math.abs(Number(rental.total_price) - Number(request.base_total_price)) > 0.01;
      return '<article class="ext-request" data-request-card="' + esc(request.id) + '">' +
        '<h3>' + esc(customer) + ' · ' + esc(product) + '</h3>' +
        '<p>' + esc(rental?.email || "") + (rental?.phone ? " · " + esc(rental.phone) : "") + '</p>' +
        (request.customer_note ? '<p><b>Wiadomość klienta:</b> ' + esc(request.customer_note) + '</p>' : '') +
        '<div class="ext-request-grid">' +
          '<div><small>Obecny zwrot</small><b>' + esc(dateTime(request.base_end_at)) + '</b></div>' +
          '<div><small>Proponowany zwrot</small><b>' + esc(dateTime(request.requested_end_at)) + '</b></div>' +
          '<div><small>Dodatkowy okres</small><b>' + Number(request.additional_days || 0) + ' dób</b></div>' +
          '<div><small>Obecna cena</small><b>' + money(request.base_total_price) + '</b></div>' +
          '<div><small>Nowa łączna cena</small><b>' + money(request.proposed_total_price) + '</b></div>' +
          '<div><small>Dopłata</small><b>' + money(request.additional_price) + '</b></div>' +
        '</div>' +
        (stale ? '<div class="notice" style="margin:8px 0">Dane wynajmu zmieniły się lub wynajem nie jest aktywny. Zatwierdzenie może zostać odrzucone po ponownej walidacji.</div>' : '') +
        '<label class="field" style="margin:8px 0"><small>Notatka do decyzji (opcjonalnie)</small><textarea class="ext-admin-note" maxlength="1000" data-ext-note="' + esc(request.id) + '" placeholder="Np. potwierdzono telefonicznie."></textarea></label>' +
        '<div class="ext-request-actions"><button type="button" class="btn danger" data-ext-action="reject" data-request-id="' + esc(request.id) + '">Odrzuć</button><button type="button" class="btn" data-ext-action="approve" data-request-id="' + esc(request.id) + '">Zatwierdź przedłużenie</button></div>' +
      '</article>';
    }).join("");
  }

  function updateButton() {
    if (!button) return;
    button.textContent = "Prośby o przedłużenie" + (requests.length ? " (" + requests.length + ")" : "");
    button.dataset.count = String(requests.length);
  }

  async function openModal() {
    ensureModal();
    modal.classList.remove("hidden");
    $("ext-admin-list").innerHTML = '<div class="ext-empty">Wczytywanie próśb…</div>';
    try { await loadRequests(); }
    catch (error) { $("ext-admin-list").innerHTML = '<div class="ext-empty" style="color:#9e3327">Nie udało się wczytać próśb: ' + esc(error.message || error) + '</div>'; }
  }

  async function review(decision, requestId) {
    const request = requests.find((item) => String(item.id) === String(requestId));
    if (!request) return;
    const note = document.querySelector('[data-ext-note="' + CSS.escape(String(requestId)) + '"]')?.value?.trim() || "";
    if (decision === "approve") {
      const confirmed = window.confirm(
        "Zatwierdzić przedłużenie do " + dateTime(request.requested_end_at) +
        "? Termin zwrotu i łączna cena wynajmu zostaną zaktualizowane po ponownej kontroli dostępności."
      );
      if (!confirmed) return;
    } else if (!window.confirm("Odrzucić prośbę o przedłużenie? Obecny termin i cena pozostaną bez zmian.")) return;

    const card = document.querySelector('[data-request-card="' + CSS.escape(String(requestId)) + '"]');
    card?.querySelectorAll("button").forEach((item) => { item.disabled = true; });
    try {
      const { data, error } = await window.diagrentSupabase.functions.invoke("review-rental-extension", {
        body: { request_id: requestId, decision, admin_note: note },
      });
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
      if (!data?.success) throw new Error("Nie udało się rozpatrzyć prośby.");
      const emailMessage = data.email_sent ? "Wysłano e-mail do klienta." : "Decyzja została zapisana, ale e-mail nie został wysłany: " + (data.email_error || "sprawdź historię wysyłek.");
      showNotice((decision === "approve" ? "Przedłużenie zatwierdzone. " : "Prośba odrzucona. ") + emailMessage);
      await loadRequests();
      if (decision === "approve" && data.rental) {
        showNotice("Termin i cena zostały zaktualizowane. Sprawdź dokumenty i wygeneruj ponownie umowę PDF, jeśli była już wcześniej utworzona.", false);
      }
    } catch (error) {
      showNotice(error.message || "Nie udało się rozpatrzyć prośby.", true);
      if (card) card.querySelectorAll("button").forEach((item) => { item.disabled = false; });
    }
  }

  function init() {
    const pane = $("pane-workflow");
    const actions = pane?.querySelector(".wf-head-actions");
    if (!pane || !actions || !$("wf-refresh") || !window.diagrentSupabase) return false;
    ensureModal();
    button = document.createElement("button");
    button.type = "button";
    button.className = "btn secondary";
    button.id = "wf-extension-requests";
    button.textContent = "Prośby o przedłużenie";
    button.addEventListener("click", openModal);
    actions.prepend(button);
    loadRequests().catch((error) => console.warn("DIAGRENT extension requests unavailable:", error));
    window.addEventListener("diagrent:rentals-refreshed", () => loadRequests().catch(() => {}));
    return true;
  }
  let bootAttempts = 0;
  function boot() {
    if (init()) return;
    bootAttempts += 1;
    if (bootAttempts < 30) window.setTimeout(boot, 500);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
