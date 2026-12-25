(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const db = () => window.diagrentSupabase;
  let modal = null;
  let styleAdded = false;
  let activeRental = null;
  let weeklyHours = new Map();
  let blockedDays = new Set();
  let pickedDate = "";
  let pickedTime = "";
  let year = 0;
  let month = 0;
  let busy = false;

  const money = (value) => Number(value || 0).toLocaleString("pl-PL", { style: "currency", currency: "PLN" });
  const pad = (value) => String(value).padStart(2, "0");
  const addDays = (key, days) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key || "");
    if (!match) return "";
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days));
    return date.getUTCFullYear() + "-" + pad(date.getUTCMonth() + 1) + "-" + pad(date.getUTCDate());
  };
  const dateFromKey = (key) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key || "");
    return match ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12)) : null;
  };
  const dateKey = (value) => {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Warsaw", year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(new Date(value));
    const part = (type) => parts.find((item) => item.type === type)?.value || "";
    return part("year") + "-" + part("month") + "-" + part("day");
  };
  const warsawParts = (value) => {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Warsaw", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date(value));
    const part = (type) => parts.find((item) => item.type === type)?.value || "";
    return {
      date: part("year") + "-" + part("month") + "-" + part("day"),
      minutes: Number(part("hour")) * 60 + Number(part("minute")),
    };
  };
  const weekdayFor = (key) => {
    const date = dateFromKey(key);
    return date ? (date.getUTCDay() || 7) : 0;
  };
  const formatDate = (key) => {
    const date = dateFromKey(key);
    return date ? new Intl.DateTimeFormat("pl-PL", { timeZone: "UTC", dateStyle: "long" }).format(date) : key;
  };
  const formatDateTime = (value) => new Date(value).toLocaleString("pl-PL", {
    timeZone: "Europe/Warsaw", dateStyle: "medium", timeStyle: "short",
  });
  const toLocalIso = (key, time) => new Date(key + "T" + time + ":00").toISOString();
  const dayCount = (start, end) => Math.max(1, Math.ceil((new Date(end).getTime() - new Date(start).getTime()) / 86400000));
  const warsawLocalTimeToMs = (key, timeValue) => {
    const [hour, minute] = String(timeValue || "").slice(0, 5).split(":").map(Number);
    if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
    const [year, month, day] = key.split("-").map(Number);
    const desiredAsUtc = Date.UTC(year, month - 1, day, hour, minute);
    let candidate = desiredAsUtc;
    for (let attempt = 0; attempt < 4; attempt++) {
      const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Europe/Warsaw", year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
      }).formatToParts(new Date(candidate));
      const part = (type) => Number(parts.find((item) => item.type === type)?.value);
      const representedAsUtc = Date.UTC(part("year"), part("month") - 1, part("day"), part("hour"), part("minute"), part("second"));
      const adjusted = desiredAsUtc - (representedAsUtc - candidate);
      if (adjusted === candidate) break;
      candidate = adjusted;
    }
    return candidate;
  };

  const billableDayCount = (start, end) => {
    const startMs = new Date(start).getTime();
    const endMs = new Date(end).getTime();
    const dayMs = 86400000;
    const graceMs = Number(activeRental?.billing_grace_hours ?? 2) * 3600000;
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return 0;
    if (weeklyHours.size === 0) return Math.max(1, Math.ceil(((endMs - startMs) - graceMs) / dayMs));

    const nextOpening = (fromKey) => {
      for (let offset = 0; offset < 7; offset++) {
        const key = addDays(fromKey, offset);
        const config = weeklyHours.get(weekdayFor(key));
        if (!config?.is_open) continue;
        const timestamp = warsawLocalTimeToMs(key, config.opens_at);
        if (timestamp !== null && Number.isFinite(timestamp)) return { dateKey: key, timestamp };
      }
      return null;
    };

    let days = 1;
    let previousOpeningDateKey = "";
    const startDateKey = dateKey(new Date(start));
    const maxBoundaries = Math.ceil((endMs - startMs) / dayMs) + 8;
    for (let boundary = 1; boundary <= maxBoundaries; boundary++) {
      let candidateDateKey = addDays(startDateKey, boundary);
      if (previousOpeningDateKey && candidateDateKey <= previousOpeningDateKey) {
        candidateDateKey = addDays(previousOpeningDateKey, 1);
      }
      const opening = nextOpening(candidateDateKey);
      let thresholdBase = startMs + boundary * dayMs;
      if (opening) {
        thresholdBase = Math.max(thresholdBase, opening.timestamp);
        previousOpeningDateKey = opening.dateKey;
      }
      if (endMs > thresholdBase + graceMs) days++;
      else break;
    }
    return days;
  };
  const dayLabel = (days) => {
    const value = Number(days);
    const lastTwo = value % 100;
    const last = value % 10;
    if (lastTwo >= 12 && lastTwo <= 14) return value + " dób";
    if (last === 1) return value + " doba";
    if (last >= 2 && last <= 4) return value + " doby";
    return value + " dób";
  };

  function calculateAdditionalPrice(currentDays, newDays) {
    let total = 0;
    const couponPercent = Number(activeRental.coupon_discount_percent || 0);
    const startParts = warsawParts(activeRental.start_at).date.split("-").map(Number);
    for (let day = currentDays + 1; day <= newDays; day++) {
      const date = new Date(Date.UTC(startParts[0], startParts[1]-1, startParts[2]+day-1));
      const weekday = date.getUTCDay() || 7;
      const rate = Number(activeRental.weekday_prices?.[String(weekday)] ?? activeRental.daily_price);
      const discount = couponPercent > 0
        ? couponPercent
        : day === 1 ? 0
          : day === 2 ? Number(activeRental.day2_discount_percent ?? 10)
          : day === 3 ? Number(activeRental.day3_discount_percent ?? 20)
          : Number(activeRental.day4plus_discount_percent ?? 30);
      total += rate * (1 - discount / 100);
    }
    return Math.round((total + Number.EPSILON) * 100) / 100;
  }

  function minimumDate() {
    const base = warsawParts(activeRental.end_at).date;
    return addDays(base, 1);
  }

  function maximumDate() {
    return addDays(warsawParts(activeRental.end_at).date, 90);
  }

  function slotsFor(key) {
    const config = weeklyHours.get(weekdayFor(key));
    if (!config || !config.is_open || blockedDays.has(key) || key < minimumDate() || key > maximumDate()) return [];
    const from = Number(config.opens_at.slice(0, 2)) * 60 + Number(config.opens_at.slice(3, 5));
    const until = Number(config.closes_at.slice(0, 2)) * 60 + Number(config.closes_at.slice(3, 5));
    const today = dateKey(new Date());
    const now = warsawParts(new Date()).minutes;
    const base = warsawParts(activeRental.end_at);
    const minimum = key === base.date ? base.minutes : -1;
    const currentDayMinimum = key === today ? now : -1;
    const values = [];
    for (let minute = from; minute <= until; minute += 30) {
      if (minute <= minimum || minute <= currentDayMinimum) continue;
      values.push(pad(Math.floor(minute / 60)) + ":" + pad(minute % 60));
    }
    return values;
  }

  function ensureStyles() {
    if (styleAdded) return;
    styleAdded = true;
    const style = document.createElement("style");
    style.textContent = [
      "#adm-ext-modal{position:fixed;inset:0;z-index:51000;display:flex;align-items:center;justify-content:center;padding:14px}",
      "#adm-ext-modal[hidden]{display:none!important}",
      "#adm-ext-modal .adm-ext-backdrop{position:absolute;inset:0;background:#17171799}",
      "#adm-ext-modal .adm-ext-dialog{position:relative;width:min(900px,100%);max-height:94vh;overflow:auto;background:#fff;border-radius:16px;padding:22px;box-shadow:0 20px 70px #0004}",
      "#adm-ext-modal .adm-ext-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px}",
      "#adm-ext-modal h3{margin:4px 0 8px;font-size:21px}",
      "#adm-ext-modal .adm-ext-eyebrow{font-size:11px;font-weight:900;letter-spacing:1.2px;color:#a06a43}",
      "#adm-ext-modal .adm-ext-muted{font-size:13px;color:#716b64;line-height:1.5}",
      "#adm-ext-modal .adm-ext-current{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:14px 0}",
      "#adm-ext-modal .adm-ext-info{background:#f8f5f0;padding:11px;border-radius:9px;min-width:0}",
      "#adm-ext-modal .adm-ext-info small{display:block;color:#716b64;font-size:11px}",
      "#adm-ext-modal .adm-ext-info b{display:block;font-size:13px;overflow-wrap:anywhere;margin-top:3px}",
      "#adm-ext-modal .adm-ext-main{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(240px,.9fr);gap:14px}",
      "#adm-ext-modal .adm-ext-panel{border:1px solid #e8e1d8;border-radius:12px;padding:14px;min-width:0}",
      "#adm-ext-modal .adm-ext-month{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:12px}",
      "#adm-ext-modal .adm-ext-month button{width:34px;height:34px;border:1px solid #e8e1d8;border-radius:8px;background:#fff;cursor:pointer;font-size:19px}",
      "#adm-ext-modal .adm-ext-month button:disabled{opacity:.35;cursor:not-allowed}",
      "#adm-ext-modal .adm-ext-weekdays,#adm-ext-modal .adm-ext-days{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:5px}",
      "#adm-ext-modal .adm-ext-weekdays span{text-align:center;font-size:11px;font-weight:800;color:#716b64;padding:6px 0}",
      "#adm-ext-modal .adm-ext-day{min-height:38px;border:1px solid #e8e1d8;background:#fff;border-radius:8px;cursor:pointer;font:inherit}",
      "#adm-ext-modal .adm-ext-day.is-selected{background:#e8792d;border-color:#e8792d;color:#fff;font-weight:800}",
      "#adm-ext-modal .adm-ext-day.is-disabled{background:#f5f3f0;color:#b9b3ab;border-color:#eee9e2;cursor:not-allowed}",
      "#adm-ext-modal .adm-ext-day.is-today{box-shadow:inset 0 0 0 1px #e8792d}",
      "#adm-ext-modal .adm-ext-slots{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;margin-top:10px}",
      "#adm-ext-modal .adm-ext-slot{padding:9px 5px;border:1px solid #e8e1d8;background:#fff;border-radius:8px;cursor:pointer;font-weight:700}",
      "#adm-ext-modal .adm-ext-slot.is-selected{background:#292929;color:#fff;border-color:#292929}",
      "#adm-ext-modal .adm-ext-empty{font-size:12px;color:#716b64;padding:10px 0;margin:0}",
      "#adm-ext-modal .adm-ext-price{background:#fff8f1;border:1px solid #f1dfcf;border-radius:10px;padding:13px;margin-top:14px}",
      "#adm-ext-modal .adm-ext-price strong{display:block;font-size:18px;color:#292929;margin-top:4px}",
      "#adm-ext-modal .adm-ext-compare{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px}",
      "#adm-ext-modal .adm-ext-compare>div{background:#f8f5f0;padding:10px;border-radius:8px}",
      "#adm-ext-modal .adm-ext-compare small{display:block;color:#716b64;font-size:11px}",
      "#adm-ext-modal .adm-ext-compare b{display:block;margin-top:4px;font-size:14px}",
      "#adm-ext-modal .adm-ext-note{width:100%;box-sizing:border-box;min-height:56px;padding:10px 12px;border:1px solid #ded7cf;border-radius:8px;font:inherit;margin-top:12px}",
      "#adm-ext-modal .adm-ext-actions{display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;margin-top:16px}",
      "#adm-ext-modal .adm-ext-status{font-size:13px;margin-top:10px;min-height:18px;color:#9e3327}",
      "@media(max-width:680px){#adm-ext-modal .adm-ext-dialog{padding:14px;max-height:96vh}#adm-ext-modal .adm-ext-main{grid-template-columns:1fr}#adm-ext-modal .adm-ext-current{grid-template-columns:1fr 1fr}#adm-ext-modal .adm-ext-head{align-items:center}}",
    ].join("");
    document.head.appendChild(style);
  }

  function ensureModal() {
    if (modal) return;
    ensureStyles();
    modal = document.createElement("div");
    modal.id = "adm-ext-modal";
    modal.hidden = true;
    modal.innerHTML =
      '<div class="adm-ext-backdrop" data-adm-ext-close></div>' +
      '<section class="adm-ext-dialog" role="dialog" aria-modal="true" aria-labelledby="adm-ext-title">' +
        '<div class="adm-ext-head"><div><div class="adm-ext-eyebrow">DIAGRENT / CENTRUM OBSŁUGI</div><h3 id="adm-ext-title">Przedłużenie najmu</h3><p class="adm-ext-muted" id="adm-ext-subtitle"></p></div><button type="button" class="btn secondary" data-adm-ext-close>Zamknij</button></div>' +
        '<div class="adm-ext-current" id="adm-ext-current"></div>' +
        '<div class="adm-ext-main">' +
          '<div class="adm-ext-panel"><div class="adm-ext-month"><button type="button" id="adm-ext-prev" data-adm-ext-prev aria-label="Poprzedni miesiąc">‹</button><strong id="adm-ext-month"></strong><button type="button" id="adm-ext-next" data-adm-ext-next aria-label="Następny miesiąc">›</button></div><div class="adm-ext-weekdays"><span>Pn</span><span>Wt</span><span>Śr</span><span>Cz</span><span>Pt</span><span>So</span><span>Nd</span></div><div class="adm-ext-days" id="adm-ext-days"></div></div>' +
          '<div class="adm-ext-panel"><b>Godzina zwrotu</b><div class="adm-ext-muted" id="adm-ext-day-label">Najpierw wybierz dzień.</div><div class="adm-ext-slots" id="adm-ext-slots"></div><div class="adm-ext-price"><span class="adm-ext-muted">Dopłata za przedłużenie</span><strong id="adm-ext-additional">—</strong><div class="adm-ext-muted" id="adm-ext-price-detail">Wybierz termin, aby obliczyć cenę.</div><div class="adm-ext-compare"><div><small>Dotychczasowa cena</small><b id="adm-ext-before">—</b></div><div><small>Nowa łączna cena</small><b id="adm-ext-after">—</b></div><div><small>Dotychczasowy okres</small><b id="adm-ext-before-end">—</b></div><div><small>Nowy okres</small><b id="adm-ext-after-end">—</b></div></div></div></div>' +
        '</div>' +
        '<textarea class="adm-ext-note" id="adm-ext-note" maxlength="1000" placeholder="Notatka administratora (opcjonalnie)"></textarea>' +
        '<div class="adm-ext-status" id="adm-ext-status" role="status"></div>' +
        '<div class="adm-ext-actions"><button type="button" class="btn secondary" data-adm-ext-close>Anuluj</button><button type="button" class="btn" id="adm-ext-submit" disabled>Przedłuż najem</button></div>' +
      '</section>';
    document.body.appendChild(modal);
    modal.addEventListener("click", (event) => {
      if (event.target.closest("[data-adm-ext-close]")) closeModal();
      if (event.target.closest("[data-adm-ext-prev]")) moveMonth(-1);
      if (event.target.closest("[data-adm-ext-next]")) moveMonth(1);
      const dayButton = event.target.closest("[data-adm-ext-day]");
      if (dayButton && !dayButton.disabled) {
        pickedDate = dayButton.dataset.admExtDay;
        if (!slotsFor(pickedDate).includes(pickedTime)) pickedTime = "";
        renderCalendar();
        updateEstimate();
      }
      const slotButton = event.target.closest("[data-adm-ext-slot]");
      if (slotButton && !slotButton.disabled) {
        pickedTime = slotButton.dataset.admExtSlot;
        renderCalendar();
        updateEstimate();
      }
      if (event.target.closest("#adm-ext-submit")) submitExtension();
    });
    modal.addEventListener("keydown", (event) => {
      if (event.key === "Escape") closeModal();
    });
  }

  function closeModal() {
    if (!modal) return;
    modal.hidden = true;
    document.body.style.overflow = "";
  }

  function currentMonthFirst() {
    return year + "-" + pad(month + 1) + "-01";
  }

  function renderCalendar() {
    if (!activeRental || !modal) return;
    const first = new Date(Date.UTC(year, month, 1, 12));
    const monthName = new Intl.DateTimeFormat("pl-PL", { timeZone: "UTC", month: "long", year: "numeric" }).format(first);
    $("adm-ext-month").textContent = monthName.charAt(0).toLocaleUpperCase("pl-PL") + monthName.slice(1);
    const minKey = minimumDate();
    const maxKey = maximumDate();
    const today = dateKey(new Date());
    const minMonth = minKey.slice(0, 7) + "-01";
    $("adm-ext-prev").disabled = currentMonthFirst() <= minMonth;
    const currentMonthIndex = year * 12 + month;
    const maxMonthIndex = Number(maxKey.slice(0, 4)) * 12 + (Number(maxKey.slice(5, 7)) - 1);
    $("adm-ext-next").disabled = currentMonthIndex >= maxMonthIndex;
    const daysEl = $("adm-ext-days");
    daysEl.replaceChildren();
    const offset = first.getUTCDay() === 0 ? 6 : first.getUTCDay() - 1;
    const count = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    for (let i = 0; i < offset; i++) {
      const blank = document.createElement("span");
      daysEl.appendChild(blank);
    }
    for (let day = 1; day <= count; day++) {
      const key = year + "-" + pad(month + 1) + "-" + pad(day);
      const config = weeklyHours.get(weekdayFor(key));
      const available = Boolean(config?.is_open) && !blockedDays.has(key) && slotsFor(key).length > 0;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "adm-ext-day";
      button.textContent = String(day);
      button.dataset.admExtDay = key;
      button.disabled = !available;
      if (!available) button.classList.add("is-disabled");
      if (key === pickedDate) button.classList.add("is-selected");
      if (key === today) button.classList.add("is-today");
      button.setAttribute("aria-pressed", String(key === pickedDate));
      daysEl.appendChild(button);
    }
    const endRemainder = (offset + count) % 7;
    if (endRemainder) {
      for (let i = endRemainder; i < 7; i++) daysEl.appendChild(document.createElement("span"));
    }
    const slotsEl = $("adm-ext-slots");
    slotsEl.replaceChildren();
    const times = pickedDate ? slotsFor(pickedDate) : [];
    $("adm-ext-day-label").textContent = pickedDate ? formatDate(pickedDate) : "Najpierw wybierz dzień.";
    if (!times.length) {
      const empty = document.createElement("p");
      empty.className = "adm-ext-empty";
      empty.textContent = "Brak dostępnych godzin dla wybranego dnia.";
      slotsEl.appendChild(empty);
    } else {
      for (const time of times) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "adm-ext-slot";
        button.dataset.admExtSlot = time;
        button.textContent = time;
        if (time === pickedTime) button.classList.add("is-selected");
        button.setAttribute("aria-pressed", String(time === pickedTime));
        slotsEl.appendChild(button);
      }
    }
    $("adm-ext-submit").disabled = busy || !pickedDate || !pickedTime || !times.includes(pickedTime);
  }

  function moveMonth(delta) {
    month += delta;
    if (month < 0) { month = 11; year -= 1; }
    if (month > 11) { month = 0; year += 1; }
    renderCalendar();
  }

  function updateEstimate() {
    if (!activeRental) return;
    if (!pickedDate || !pickedTime || !slotsFor(pickedDate).includes(pickedTime)) {
      $("adm-ext-additional").textContent = "—";
      $("adm-ext-after").textContent = "—";
      $("adm-ext-after-end").textContent = "Wybierz termin";
      $("adm-ext-price-detail").textContent = "Wybierz dostępny dzień i godzinę zwrotu.";
      $("adm-ext-submit").disabled = true;
      return;
    }
    const requestedIso = toLocalIso(pickedDate, pickedTime);
    const newDays = Math.max(Number(activeRental.rental_days), billableDayCount(activeRental.start_at, requestedIso));
    const additional = calculateAdditionalPrice(Number(activeRental.rental_days), newDays);
    const proposedTotal = Math.round((Number(activeRental.total_price) + additional + Number.EPSILON) * 100) / 100;
    const extraDays = Math.max(0, newDays - Number(activeRental.rental_days));
    $("adm-ext-additional").textContent = money(additional);
    $("adm-ext-before").textContent = money(activeRental.total_price);
    $("adm-ext-after").textContent = money(proposedTotal);
    $("adm-ext-before-end").textContent = formatDateTime(activeRental.end_at);
    $("adm-ext-after-end").textContent = formatDateTime(requestedIso);
    $("adm-ext-price-detail").textContent = "Nowy okres: " + dayLabel(newDays) + ". Dodatkowy okres: " + dayLabel(extraDays) +
      (Number(activeRental.coupon_discount_percent || 0) > 0
        ? ". Zachowany zostaje rabat z kodu użytego przy pierwotnym zamówieniu."
        : ". Zastosowano rabat za długość wynajmu.");
    $("adm-ext-submit").disabled = busy;
  }

  async function invoke(body) {
    const client = db();
    if (!client) throw new Error("Nie znaleziono połączenia z bazą DIAGRENT.");
    const { data: sessionData } = await client.auth.getSession();
    const token = sessionData?.session?.access_token;
    if (!token) throw new Error("Sesja administratora wygasła. Zaloguj się ponownie.");
    const { data, error } = await client.functions.invoke("admin-extend-rental", {
      body,
      headers: { Authorization: "Bearer " + token },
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
    return data;
  }

  async function openModal(rental) {
    ensureModal();
    activeRental = rental;
    pickedDate = "";
    pickedTime = "";
    busy = true;
    $("adm-ext-status").textContent = "Wczytywanie danych wynajmu i kalendarza…";
    $("adm-ext-current").innerHTML = "";
    $("adm-ext-days").replaceChildren();
    $("adm-ext-slots").replaceChildren();
    $("adm-ext-submit").disabled = true;
    modal.hidden = false;
    document.body.style.overflow = "hidden";

    try {
      const loaded = await invoke({ action: "load", rental_id: rental.id });
      activeRental = loaded.rental;
      $("adm-ext-title").textContent = "Przedłużenie: " + (activeRental.product_name || "wynajem");
      $("adm-ext-subtitle").textContent = [activeRental.first_name, activeRental.last_name].filter(Boolean).join(" ") +
        (activeRental.email ? " · " + activeRental.email : "");
      $("adm-ext-current").innerHTML =
        '<div class="adm-ext-info"><small>Obecny termin zwrotu</small><b>' + formatDateTime(activeRental.end_at) + "</b></div>" +
        '<div class="adm-ext-info"><small>Obecna cena</small><b>' + money(activeRental.total_price) + "</b></div>" +
        '<div class="adm-ext-info"><small>Dotychczasowy okres</small><b>' + dayLabel(activeRental.rental_days) + "</b></div>";

      const [hoursResult, blockedResult] = await Promise.all([
        db().from("rental_weekly_hours").select("day_of_week,is_open,opens_at,closes_at"),
        db().rpc("get_public_rental_blocked_days", {
          p_product_id: activeRental.product_id,
          p_from: dateKey(new Date()),
          p_until: maximumDate(),
          p_exclude_inquiry_id: activeRental.id,
        }),
      ]);
      if (hoursResult.error) throw hoursResult.error;
      if (blockedResult.error) throw blockedResult.error;
      weeklyHours = new Map((hoursResult.data || []).map((row) => [Number(row.day_of_week), {
        is_open: Boolean(row.is_open),
        opens_at: String(row.opens_at || "10:00").slice(0, 5),
        closes_at: String(row.closes_at || "21:00").slice(0, 5),
      }]));
      if ([1, 2, 3, 4, 5, 6, 7].some((day) => !weeklyHours.has(day))) {
        throw new Error("Harmonogram nie zawiera ustawień dla wszystkich siedmiu dni tygodnia.");
      }
      blockedDays = new Set((blockedResult.data || []).map((row) => String(row.blocked_day).slice(0, 10)));

      const first = dateFromKey(minimumDate());
      year = first.getUTCFullYear();
      month = first.getUTCMonth();
      for (let offset = 0; offset <= 90; offset++) {
        const key = addDays(minimumDate(), offset);
        const times = slotsFor(key);
        if (!times.length) continue;
        const baseMinutes = warsawParts(activeRental.end_at).minutes;
        const sameTime = times.find((time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) === baseMinutes);
        const laterTime = times.find((time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) >= baseMinutes);
        pickedDate = key;
        pickedTime = sameTime || laterTime || times[0];
        break;
      }
      $("adm-ext-status").textContent = pickedDate ? "" : "Brak dostępnego terminu w najbliższych 90 dobach.";
      busy = false;
      renderCalendar();
      updateEstimate();
    } catch (error) {
      $("adm-ext-status").textContent = error?.message || "Nie udało się wczytać kalendarza przedłużenia.";
      busy = false;
    }
  }

  async function submitExtension() {
    if (busy || !activeRental || !pickedDate || !pickedTime || !slotsFor(pickedDate).includes(pickedTime)) return;
    const requestedEndAt = toLocalIso(pickedDate, pickedTime);
    if (!window.confirm("Przedłużyć wynajem do " + formatDateTime(requestedEndAt) +
      "? Termin zwrotu i łączna cena zostaną zaktualizowane, a klient otrzyma wiadomość e-mail.")) return;

    busy = true;
    $("adm-ext-submit").disabled = true;
    $("adm-ext-submit").textContent = "Zapisywanie…";
    $("adm-ext-status").textContent = "Ponowna kontrola dostępności i zapis przedłużenia…";
    try {
      const result = await invoke({
        action: "extend",
        rental_id: activeRental.id,
        requested_end_at: requestedEndAt,
        admin_note: $("adm-ext-note").value.trim(),
      });
      const cached = (window.__diagrentRentalCache || []).find((item) => String(item.id) === String(activeRental.id));
      if (cached) {
        cached.end_at = result.rental.end_at;
        cached.rental_days = result.rental.rental_days;
        cached.total_price = result.rental.total_price;
      }
      closeModal();
      window.dispatchEvent(new CustomEvent("diagrent:rentals-updated"));
      const message = result.email_sent
        ? "Najem został przedłużony. Klient otrzymał potwierdzenie e-mail."
        : "Najem został przedłużony, ale e-mail nie został wysłany: " + (result.email_error || "sprawdź historię wysyłek.");
      if (typeof window.DiagrentShowNotice === "function") window.DiagrentShowNotice(message, !result.email_sent);
      else window.alert(message);
      setTimeout(() => {
        if (typeof window.DiagrentRefreshRentals === "function") window.DiagrentRefreshRentals();
      }, 300);
    } catch (error) {
      $("adm-ext-status").textContent = error?.message || "Nie udało się przedłużyć wynajmu.";
      busy = false;
      $("adm-ext-submit").disabled = false;
      $("adm-ext-submit").textContent = "Przedłuż najem";
    }
  }

  function closeModal() {
    if (!modal) return;
    modal.hidden = true;
    document.body.style.overflow = "";
    busy = false;
  }

  function syncButton() {
    const detail = $("wf-detail");
    if (!detail) return;
    const selected = document.querySelector("#wf-list .wf-rental.selected");
    const id = selected?.dataset.id;
    const rental = (window.__diagrentRentalCache || []).find((item) => String(item.id) === String(id));
    const actions = detail.querySelector(".wf-steps .wf-step:first-child .wf-step-actions");
    const existing = detail.querySelector('[data-action="extend-rental"]');
    if (!actions || !rental || rental.status !== "confirmed") {
      existing?.remove();
      return;
    }
    if (existing) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn secondary";
    button.dataset.action = "extend-rental";
    button.dataset.id = String(rental.id);
    button.textContent = "Przedłuż najem";
    actions.appendChild(button);
  }

  function init() {
    const detail = $("wf-detail");
    if (!detail || !window.diagrentSupabase) return false;
    const observer = new MutationObserver(syncButton);
    observer.observe(detail, { childList: true, subtree: true });
    syncButton();
    document.addEventListener("click", (event) => {
      const button = event.target.closest('[data-action="extend-rental"]');
      if (!button) return;
      event.preventDefault();
      event.stopPropagation();
      const rental = (window.__diagrentRentalCache || []).find((item) => String(item.id) === String(button.dataset.id));
      if (rental) openModal(rental);
    }, true);
    return true;
  }

  let attempts = 0;
  function boot() {
    if (init()) return;
    attempts += 1;
    if (attempts < 40) window.setTimeout(boot, 500);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();