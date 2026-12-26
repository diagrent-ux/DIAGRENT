(() => {
  "use strict";

  const db = () => window.diagrentSupabase;
  const pad = value => String(value).padStart(2, "0");
  const timeToMinutes = value => {
    const match = /^(\d{2}):(\d{2})$/.exec(String(value || ""));
    return match ? Number(match[1]) * 60 + Number(match[2]) : NaN;
  };
  const businessFormatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Warsaw", year: "numeric", month: "2-digit",
    day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  });
  const businessNow = () => {
    const parts = businessFormatter.formatToParts(new Date());
    const part = type => parts.find(item => item.type === type)?.value || "00";
    return {
      date: part("year") + "-" + part("month") + "-" + part("day"),
      minutes: Number(part("hour")) * 60 + Number(part("minute"))
    };
  };
  const dateFromKey = key => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key || "");
    return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12) : null;
  };
  const dateKey = date => date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate());
  const formatLocalValue = value => {
    if (!value) return "";
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return "";
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  };

  let basePromise = null;
  let baseState = {
    loaded: false, error: "", weeklyHours: new Map(), leadHours: 2,
    globalDays: new Set(), globalTimeBlocks: []
  };
  const productBlockedCache = new Map();
  const pickers = new Set();

  function rangeEnd() {
    const from = businessNow().date;
    const untilDate = new Date(from + "T12:00:00");
    untilDate.setMonth(untilDate.getMonth() + 18);
    return { from, until: dateKey(untilDate) };
  }

  async function loadBaseData() {
    if (baseState.loaded) return baseState;
    if (basePromise) return basePromise;
    basePromise = (async () => {
      baseState.error = "";
      try {
        const { from, until } = rangeEnd();
        const fromDate = new Date(from + "T00:00:00");
        const globalBlocksUntil = new Date(until + "T23:59:59");
        const [hoursResult, leadResult, globalDaysResult, timeBlocksResult] = await Promise.all([
          db().from("rental_weekly_hours").select("day_of_week,is_open,opens_at,closes_at"),
          db().rpc("get_public_rental_minimum_lead_hours"),
          db().rpc("get_public_rental_global_blocked_days", { p_from: from, p_until: until }),
          db().rpc("get_public_rental_global_time_blocks", {
            p_from: fromDate.toISOString(),
            p_until: globalBlocksUntil.toISOString()
          })
        ]);
        if (hoursResult.error) throw hoursResult.error;
        if (leadResult.error) throw leadResult.error;
        if (globalDaysResult.error) throw globalDaysResult.error;
        if (timeBlocksResult.error) throw timeBlocksResult.error;
        const hours = new Map((hoursResult.data || []).map(row => [Number(row.day_of_week), {
          is_open: Boolean(row.is_open),
          opens_at: String(row.opens_at || "10:00").slice(0, 5),
          closes_at: String(row.closes_at || "21:00").slice(0, 5)
        }]));
        for (let day = 1; day <= 7; day++) {
          if (!hours.has(day)) throw new Error("Harmonogram nie zawiera ustawień dla wszystkich siedmiu dni tygodnia.");
        }
        const leadHours = Number(leadResult.data);
        if (!Number.isFinite(leadHours) || leadHours < 0 || leadHours > 168) {
          throw new Error("Nieprawidłowa konfiguracja minimalnego wyprzedzenia rezerwacji.");
        }
        baseState = {
          loaded: true,
          error: "",
          weeklyHours: hours,
          leadHours,
          globalDays: new Set((globalDaysResult.data || []).map(row => String(row.blocked_day).slice(0, 10))),
          globalTimeBlocks: (timeBlocksResult.data || []).map(block => ({
            startMs: Date.parse(block.starts_at),
            endMs: Date.parse(block.ends_at)
          })).filter(block => Number.isFinite(block.startMs) && Number.isFinite(block.endMs) && block.endMs > block.startMs)
        };
        return baseState;
      } catch (error) {
        baseState.loaded = false;
        baseState.error = error?.message || "Nie udało się pobrać konfiguracji kalendarza.";
        throw error;
      } finally {
        basePromise = null;
        pickers.forEach(picker => picker.refresh());
      }
    })();
    return basePromise;
  }

  async function loadProductBlockedDays(productId, excludeInquiryId) {
    if (!productId) return { days: new Set(), error: "Najpierw wybierz produkt." };
    const cacheKey = String(productId) + "|" + String(excludeInquiryId || "");
    if (productBlockedCache.has(cacheKey)) return productBlockedCache.get(cacheKey);
    const promise = (async () => {
      const { from, until } = rangeEnd();
      const { data, error } = await db().rpc("get_public_rental_blocked_days", {
        p_product_id: String(productId),
        p_from: from,
        p_until: until,
        p_exclude_inquiry_id: excludeInquiryId || null
      });
      if (error) throw error;
      return { days: new Set((data || []).map(row => String(row.blocked_day).slice(0, 10))), error: "" };
    })();
    productBlockedCache.set(cacheKey, promise);
    try {
      const result = await promise;
      productBlockedCache.set(cacheKey, result);
      return result;
    } catch (error) {
      productBlockedCache.delete(cacheKey);
      return { days: new Set(), error: error?.message || "Nie udało się pobrać dostępności produktu." };
    }
  }

  function parts(input) {
    const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(input?.value || "");
    return match ? { date: match[1], time: match[2] } : null;
  }

  function createPicker(input, kind, label, options) {
    if (!input || input.dataset.workflowCalendarReady === "true") return null;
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
    input.dataset.workflowCalendarReady = "true";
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
      "<div class='rental-calendar-days' data-days></div><div class='rental-calendar-time-area'><div class='rental-calendar-time-heading'><strong>Godzina " + label.toLowerCase() + "</strong><span>Co 30 minut</span></div><div class='rental-calendar-slots' data-slots><p class='rental-calendar-empty'>Najpierw wybierz dzień.</p></div></div>" +
      "<div class='rental-calendar-footer'><div class='rental-calendar-summary' data-summary>Wybierz dzień i godzinę.</div><button type='button' class='rental-calendar-confirm' data-confirm disabled>Potwierdź termin</button></div></section>";
    document.body.appendChild(overlay);

    const q = selector => overlay.querySelector(selector);
    const dialog = q(".rental-calendar-dialog");
    const monthEl = q("[data-month]");
    const daysEl = q("[data-days]");
    const slotsEl = q("[data-slots]");
    const summaryEl = q("[data-summary]");
    const confirmEl = q("[data-confirm]");
    const prevEl = q("[data-prev]");
    const nextEl = q("[data-next]");
    const triggerValue = trigger.querySelector("[data-calendar-trigger-value]");
    const dateFormatter = new Intl.DateTimeFormat("pl-PL", { day: "2-digit", month: "long", year: "numeric" });
    const displayFormatter = new Intl.DateTimeFormat("pl-PL", { weekday: "short", day: "2-digit", month: "short", year: "numeric" });
    let year = new Date().getFullYear();
    let month = new Date().getMonth();
    let pickedDate = "";
    let pickedTime = "";
    let oldFocus = null;
    let oldOverflow = "";
    let blockedDays = new Set();
    let blockedLoading = false;
    let blockedError = "";
    let lastAvailabilityKey = "";
    let availabilityRequest = 0;

    const getStart = () => options.startInput || null;
    const getProductId = () => String(options.getProductId?.() || "");
    const getExcludeId = () => String(options.getExcludeInquiryId?.() || "");
    const configFor = key => {
      const date = dateFromKey(key);
      return date ? baseState.weeklyHours.get(date.getDay() || 7) || null : null;
    };
    const minKey = () => {
      const pickup = kind === "return" ? parts(getStart()) : null;
      const today = businessNow().date;
      return pickup && pickup.date > today ? pickup.date : today;
    };
    const loadBlocked = () => {
      const productId = getProductId();
      const excludeId = getExcludeId();
      const key = productId + "|" + excludeId;
      if (key === lastAvailabilityKey && (blockedLoading || !blockedError)) return;
      lastAvailabilityKey = key;
      blockedLoading = true;
      blockedError = "";
      blockedDays = new Set();
      const requestId = ++availabilityRequest;
      render();
      loadProductBlockedDays(productId, excludeId).then(result => {
        if (requestId !== availabilityRequest) return;
        blockedLoading = false;
        blockedDays = result.days;
        blockedError = result.error || "";
        render();
      });
    };
    const slotsFor = key => {
      if (!baseState.loaded || baseState.error || blockedLoading || blockedError || !getProductId()) return [];
      const config = configFor(key);
      if (!config?.is_open) return [];
      if (baseState.globalDays.has(key) || blockedDays.has(key)) return [];
      const from = timeToMinutes(config.opens_at);
      const until = timeToMinutes(config.closes_at);
      if (!Number.isFinite(from) || !Number.isFinite(until) || until < from) return [];
      const pickup = kind === "return" ? parts(getStart()) : null;
      const now = businessNow();
      const times = [];
      for (let minutes = from; minutes <= until; minutes += 30) {
        const hour = pad(Math.floor(minutes / 60));
        const minute = pad(minutes % 60);
        const value = hour + ":" + minute;
        const candidate = new Date(key + "T" + value);
        if (kind === "pickup" && candidate.getTime() < Date.now() + baseState.leadHours * 3600000) continue;
        if (kind === "return" && key === now.date && minutes <= now.minutes) continue;
        if (pickup && (key < pickup.date || (key === pickup.date && minutes <= timeToMinutes(pickup.time)))) continue;
        const candidateMs = candidate.getTime();
        if (baseState.globalTimeBlocks.some(block => candidateMs >= block.startMs && candidateMs < block.endMs)) continue;
        times.push(value);
      }
      return times;
    };
    const hasSlots = key => {
      const pickup = kind === "return" ? parts(getStart()) : null;
      if (pickup && key <= pickup.date) return false;
      return slotsFor(key).length > 0;
    };
    const ensureDate = () => {
      if (!pickedDate || !baseState.loaded || blockedLoading || blockedError || !getProductId()) return;
      const min = minKey();
      const base = pickedDate < min ? min : pickedDate;
      if (hasSlots(base)) {
        pickedDate = base;
        return;
      }
      const date = dateFromKey(base);
      if (!date) return;
      for (let offset = 1; offset <= 730; offset++) {
        const next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset, 12);
        const key = dateKey(next);
        if (hasSlots(key)) {
          pickedDate = key;
          year = next.getFullYear();
          month = next.getMonth();
          pickedTime = "";
          return;
        }
      }
    };
    const updateTrigger = () => {
      const selected = parts(input);
      if (!selected) {
        triggerValue.textContent = "Wybierz datę i godzinę";
        trigger.classList.remove("has-value");
      } else {
        triggerValue.textContent = displayFormatter.format(dateFromKey(selected.date)) + " · " + selected.time;
        trigger.classList.add("has-value");
      }
    };

    function render() {
      if (pickedDate) ensureDate();
      if (!baseState.loaded && !baseState.error) loadBaseData().then(render).catch(render);
      const minMonth = minKey().slice(0, 7) + "-01";
      const first = new Date(year, month, 1, 12);
      const monthKey = dateKey(first);
      prevEl.disabled = monthKey <= minMonth;
      const title = new Intl.DateTimeFormat("pl-PL", { month: "long", year: "numeric" }).format(first);
      monthEl.textContent = title.charAt(0).toLocaleUpperCase("pl-PL") + title.slice(1);
      daysEl.replaceChildren();
      const offset = (first.getDay() + 6) % 7;
      const count = new Date(year, month + 1, 0).getDate();
      for (let i = 0; i < offset; i++) {
        const blank = document.createElement("span");
        blank.className = "rental-calendar-day-spacer";
        daysEl.appendChild(blank);
      }
      const now = businessNow();
      for (let day = 1; day <= count; day++) {
        const date = new Date(year, month, day, 12);
        const key = dateKey(date);
        const config = configFor(key);
        const globalBlocked = baseState.globalDays.has(key);
        const productBlocked = blockedDays.has(key);
        const closed = !baseState.loaded || !config?.is_open || globalBlocked || productBlocked || blockedLoading || Boolean(blockedError);
        const button = document.createElement("button");
        button.type = "button";
        button.className = "rental-calendar-day";
        button.textContent = String(day);
        button.setAttribute("aria-label", dateFormatter.format(date));
        button.setAttribute("aria-pressed", String(key === pickedDate));
        if (key === now.date) button.classList.add("is-today");
        if (key === pickedDate) button.classList.add("is-selected");
        if (globalBlocked || productBlocked) {
          button.classList.add("is-blocked");
          button.setAttribute("aria-label", dateFormatter.format(date) + ", termin niedostępny");
        } else if (closed) {
          button.classList.add("is-closed");
        }
        button.disabled = closed || key < minKey() || !hasSlots(key);
        button.addEventListener("click", () => {
          pickedDate = key;
          if (!slotsFor(key).includes(pickedTime)) pickedTime = "";
          render();
        });
        daysEl.appendChild(button);
      }
      const remainder = (offset + count) % 7;
      if (remainder) {
        for (let i = remainder; i < 7; i++) {
          const blank = document.createElement("span");
          blank.className = "rental-calendar-day-spacer";
          daysEl.appendChild(blank);
        }
      }
      slotsEl.replaceChildren();
      let hint = "";
      if (!getProductId()) hint = "Najpierw wybierz produkt w formularzu.";
      else if (!baseState.loaded) hint = baseState.error || "Wczytywanie harmonogramu godzin i blokad…";
      else if (blockedLoading) hint = "Wczytywanie dostępności wybranego produktu…";
      else if (blockedError) hint = "Nie udało się pobrać dostępności produktu: " + blockedError;
      else if (!pickedDate) hint = "Najpierw wybierz dzień w kalendarzu.";
      else if (!configFor(pickedDate)?.is_open) hint = "W tym dniu DIAGRENT jest zamknięty.";
      const times = pickedDate ? slotsFor(pickedDate) : [];
      if (hint || !times.length) {
        const p = document.createElement("p");
        p.className = "rental-calendar-empty";
        p.textContent = hint || "Brak dostępnych godzin dla wybranego dnia i terminu.";
        slotsEl.appendChild(p);
      } else {
        for (const time of times) {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "rental-calendar-slot";
          button.textContent = time;
          button.setAttribute("aria-pressed", String(time === pickedTime));
          if (time === pickedTime) button.classList.add("is-selected");
          button.addEventListener("click", () => {
            pickedTime = time;
            render();
          });
          slotsEl.appendChild(button);
        }
      }
      const canConfirm = Boolean(pickedDate && pickedTime && slotsFor(pickedDate).includes(pickedTime));
      confirmEl.disabled = !canConfirm;
      const selectedDate = dateFromKey(pickedDate);
      summaryEl.textContent = selectedDate && pickedTime
        ? displayFormatter.format(selectedDate) + " · " + pickedTime
        : "Wybierz dzień i godzinę.";
    }
    const close = () => {
      overlay.hidden = true;
      trigger.setAttribute("aria-expanded", "false");
      document.body.style.overflow = oldOverflow;
      if (oldFocus?.isConnected) oldFocus.focus();
    };
    const open = () => {
      oldFocus = document.activeElement;
      oldOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      const current = parts(input);
      const pickup = kind === "return" ? parts(getStart()) : null;
      pickedDate = current?.date || pickup?.date || businessNow().date;
      const selectedDate = dateFromKey(pickedDate);
      year = selectedDate.getFullYear();
      month = selectedDate.getMonth();
      pickedTime = current && slotsFor(current.date).includes(current.time) ? current.time : "";
      loadBlocked();
      render();
      overlay.hidden = false;
      trigger.setAttribute("aria-expanded", "true");
      dialog.focus();
    };
    trigger.addEventListener("click", open);
    overlay.addEventListener("click", event => { if (event.target === overlay) close(); });
    q("[data-close]").addEventListener("click", close);
    prevEl.addEventListener("click", () => {
      month--;
      if (month < 0) { month = 11; year--; }
      render();
    });
    nextEl.addEventListener("click", () => {
      month++;
      if (month > 11) { month = 0; year++; }
      render();
    });
    confirmEl.addEventListener("click", () => {
      if (!pickedDate || !pickedTime || !slotsFor(pickedDate).includes(pickedTime)) return;
      input.value = pickedDate + "T" + pickedTime;
      updateTrigger();
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      options.onChange?.();
      pickers.forEach(picker => picker.refresh());
      close();
    });
    overlay.addEventListener("keydown", event => { if (event.key === "Escape") close(); });
    input.addEventListener("change", updateTrigger);
    const picker = {
      refresh: () => { loadBlocked(); render(); updateTrigger(); },
      invalidate: () => { lastAvailabilityKey = ""; loadBlocked(); render(); updateTrigger(); },
      open, close,
      setValue: value => { input.value = value || ""; updateTrigger(); render(); }
    };
    pickers.add(picker);
    updateTrigger();
    loadBaseData().then(render).catch(render);
    if (getProductId()) loadBlocked();
    return picker;
  }

  window.DiagRENTRefreshWorkflowCalendarAvailability = function() {
    productBlockedCache.clear();
    pickers.forEach(picker => picker.invalidate());
  };

  window.DiagRENTInitWorkflowCalendars = function(options) {
    const start = document.getElementById(options.startInputId);
    const end = document.getElementById(options.endInputId);
    if (!start || !end) return null;
    const onChange = options.onChange || null;
    const startPicker = createPicker(start, "pickup", "Odbioru", {
      getProductId: options.getProductId,
      getExcludeInquiryId: options.getExcludeInquiryId,
      onChange
    });
    const endPicker = createPicker(end, "return", "Zwrotu", {
      getProductId: options.getProductId,
      getExcludeInquiryId: options.getExcludeInquiryId,
      startInput: start,
      onChange
    });
    return {
      refresh: () => { startPicker?.refresh(); endPicker?.refresh(); },
      startPicker, endPicker
    };
  };
})();