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
  let requestDeadlineAt = null;
  let requestAllowedByServer = false;
  let db = null;
  let weeklyHours = new Map();
  let weeklyHoursLoaded = false;
  let weeklyHoursError = null;
  let calendarPicker = null;
  let blockedRentalDays = new Set();

  const money = (value) => Number(value || 0).toLocaleString("pl-PL", { style: "currency", currency: "PLN" });
  const dateTime = (value) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? "—"
      : date.toLocaleString("pl-PL", { timeZone: "Europe/Warsaw", dateStyle: "long", timeStyle: "short" });
  };
  const dateTimeCompact = (value) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? "—"
      : date.toLocaleString("pl-PL", {
          timeZone: "Europe/Warsaw",
          weekday: "short",
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        });
  };
  const toLocalInput = (value) => {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return "";
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  };
  const localKey = (date) => {
    const pad = (value) => String(value).padStart(2, "0");
    return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate());
  };
  const parseInputParts = (value) => {
    const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(value || "");
    return match ? { date: match[1], time: match[2] + ":" + match[3], minutes: Number(match[2]) * 60 + Number(match[3]) } : null;
  };
  const warsawParts = (instant) => {
    const date = new Date(instant);
    if (!Number.isFinite(date.getTime())) return null;
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Warsaw",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(date);
    const part = (type) => parts.find((item) => item.type === type)?.value || "";
    const year = part("year"), month = part("month"), day = part("day");
    const hour = part("hour"), minute = part("minute");
    if (![year, month, day, hour, minute].every(Boolean)) return null;
    return {
      date: year + "-" + month + "-" + day,
      time: hour + ":" + minute,
      minutes: Number(hour) * 60 + Number(minute),
    };
  };
  const addDaysToKey = (key, days) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key || "");
    if (!match) return "";
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days));
    const pad = (value) => String(value).padStart(2, "0");
    return date.getUTCFullYear() + "-" + pad(date.getUTCMonth() + 1) + "-" + pad(date.getUTCDate());
  };
  const weekdayForKey = (dateKey) => {
    const weekday = new Date(dateKey + "T12:00:00.000Z").getUTCDay();
    return weekday === 0 ? 7 : weekday;
  };
  const businessLocalDateTimeToEpoch = (dateKey, timeValue) => {
    const match = /^(\\d{2}):(\\d{2})$/.exec(String(timeValue || "").slice(0, 5));
    if (!match) return null;
    const hour = Number(match[1]), minute = Number(match[2]);
    if (hour > 23 || minute > 59) return null;
    const [year, month, day] = dateKey.split("-").map(Number);
    const desiredAsUtc = Date.UTC(year, month - 1, day, hour, minute);
    let candidate = desiredAsUtc;
    for (let attempt = 0; attempt < 4; attempt++) {
      const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Europe/Warsaw",
        year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
      }).formatToParts(new Date(candidate));
      const part = (type) => parts.find((item) => item.type === type)?.value || "0";
      const representedAsUtc = Date.UTC(
        Number(part("year")), Number(part("month")) - 1, Number(part("day")),
        Number(part("hour")), Number(part("minute")), Number(part("second")),
      );
      const adjusted = desiredAsUtc - (representedAsUtc - candidate);
      if (adjusted === candidate) break;
      candidate = adjusted;
    }
    return candidate;
  };
  const nextAvailableReturnOpening = (fromDateKey) => {
    for (let offset = 0; offset < 7; offset++) {
      const dateKey = addDaysToKey(fromDateKey, offset);
      const config = weeklyHours.get(weekdayForKey(dateKey));
      if (!config?.is_open) continue;
      const timestamp = businessLocalDateTimeToEpoch(dateKey, config.opens_at);
      if (timestamp !== null && Number.isFinite(timestamp)) return { dateKey, timestamp };
    }
    return null;
  };
  const rentalDays = (start, end) => Math.max(1, Math.ceil((end.getTime() - start.getTime()) / 86400000));
  const rentalBillableDays = (start, end, graceHours = 2) => {
    const durationMs = end.getTime() - start.getTime();
    const grace = Number(graceHours);
    if (!Number.isFinite(durationMs) || durationMs <= 0 || !Number.isFinite(grace) || grace < 0 || grace > 12 || Math.round(grace * 2) !== grace * 2) {
      throw new Error("Nieprawidłowy okres wynajmu lub ustawienie tolerancji rozliczenia.");
    }
    if (!weeklyHours.size) return Math.max(1, Math.ceil((durationMs - grace * 3600000) / 86400000));
    if ([1, 2, 3, 4, 5, 6, 7].some((day) => !weeklyHours.has(day))) {
      throw new Error("Harmonogram nie zawiera ustawień dla wszystkich siedmiu dni tygodnia.");
    }
    const startDateKey = warsawParts(start)?.date;
    if (!startDateKey) throw new Error("Nie udało się ustalić daty rozpoczęcia wynajmu.");
    const startMs = start.getTime(), endMs = end.getTime(), graceMs = grace * 3600000;
    const maxBoundaries = Math.ceil(durationMs / 86400000) + 8;
    let billableDays = 1, previousOpeningDateKey = "";
    for (let boundary = 1; boundary <= maxBoundaries; boundary++) {
      let candidateDateKey = addDaysToKey(startDateKey, boundary);
      if (previousOpeningDateKey && candidateDateKey <= previousOpeningDateKey) {
        candidateDateKey = addDaysToKey(previousOpeningDateKey, 1);
      }
      const nextOpening = nextAvailableReturnOpening(candidateDateKey);
      let thresholdBase = startMs + boundary * 86400000;
      if (nextOpening) {
        thresholdBase = Math.max(thresholdBase, nextOpening.timestamp);
        previousOpeningDateKey = nextOpening.dateKey;
      }
      if (endMs > thresholdBase + graceMs) billableDays++;
      else break;
    }
    return billableDays;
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
  const calculateAdditionalPricing = (currentDays, newDays) => {
    let total = 0;
    let undiscounted = 0;
    const couponPercent = Number(rental.coupon_discount_percent || 0);
    const startDate = warsawParts(rental.start_at)?.date;
    if (!startDate) throw new Error("Nie udało się ustalić daty rozpoczęcia wynajmu.");
    for (let day = currentDays + 1; day <= newDays; day++) {
      const key = addDaysToKey(startDate, day - 1);
      const [year, month, dayOfMonth] = key.split("-").map(Number);
      const weekday = new Date(Date.UTC(year, month - 1, dayOfMonth)).getUTCDay() || 7;
      const rate = Number(rental.weekday_prices?.[String(weekday)] ?? rental.daily_price);
      if (!Number.isFinite(rate) || rate < 0) throw new Error("Nieprawidłowa cena wynajmu dla dnia tygodnia.");
      undiscounted += rate;
      // A coupon replaces the long-rental tier discount; it is applied to the
      // weekday-specific rate for the added day.
      const discount = couponPercent > 0
        ? couponPercent
        : day === 1 ? 0
          : day === 2 ? Number(rental.day2_discount_percent ?? 10)
          : day === 3 ? Number(rental.day3_discount_percent ?? 20)
          : Number(rental.day4plus_discount_percent ?? 30);
      total += rate * (1 - discount / 100);
    }
    return {
      total: Math.round((total + Number.EPSILON) * 100) / 100,
      undiscounted: Math.round((undiscounted + Number.EPSILON) * 100) / 100,
    };
  };

  function getDb() {
    if (db) return db;
    if (!window.supabase || !window.DIAGRENT_SUPABASE_URL || !window.DIAGRENT_SUPABASE_PUBLISHABLE_KEY) {
      throw new Error("Nie udało się połączyć z systemem DIAGRENT. Odśwież stronę.");
    }
    db = window.supabase.createClient(window.DIAGRENT_SUPABASE_URL, window.DIAGRENT_SUPABASE_PUBLISHABLE_KEY);
    return db;
  }

  function setText(id, value) {
    const el = $(id);
    if (!el) {
      console.warn("DIAGRENT extension page is missing #" + id);
      return false;
    }
    el.textContent = value;
    return true;
  }

  function requestWindowOpen() {
    const deadline = new Date(requestDeadlineAt || "").getTime();
    return requestAllowedByServer && Number.isFinite(deadline) && Date.now() < deadline;
  }

  function updateRequestWindow() {
    if (!rental || pending) return;
    if (!requestWindowOpen()) {
      $("ext-form")?.classList.add("hidden");
      $("ext-deadline")?.classList.remove("hidden");
      setText(
        "ext-deadline",
        "Termin składania próśb online upłynął. Prośbę można złożyć najpóźniej 2 godziny przed zakończeniem najmu. Skontaktuj się z DIAGRENT telefonicznie.",
      );
    }
  }

  function status(message, kind = "wait") {
    const el = $("ext-status");
    if (!el) {
      console.error("DIAGRENT extension page is missing #ext-status");
      return;
    }
    el.className = "ext-alert " + kind;
    el.textContent = message;
  }

  async function invoke(body) {
    const client = getDb();
    const { data, error } = await client.functions.invoke("request-rental-extension", { body });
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

  async function loadWeeklyHours() {
    weeklyHoursLoaded = false;
    weeklyHoursError = null;
    const { data, error } = await getDb()
      .from("rental_weekly_hours")
      .select("day_of_week,is_open,opens_at,closes_at");
    if (error) throw error;
    const nextHours = new Map((data || []).map((row) => [Number(row.day_of_week), {
      is_open: Boolean(row.is_open),
      opens_at: String(row.opens_at || "10:00").slice(0, 5),
      closes_at: String(row.closes_at || "21:00").slice(0, 5),
    }]));
    if ([1, 2, 3, 4, 5, 6, 7].some((day) => !nextHours.has(day))) {
      throw new Error("Harmonogram nie zawiera ustawień dla wszystkich siedmiu dni tygodnia.");
    }
    weeklyHours = nextHours;
    weeklyHoursLoaded = true;
    calendarPicker?.refresh();
  }

  function businessNow() {
    const formatter = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Warsaw",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    const parts = formatter.formatToParts(new Date());
    const part = (type) => parts.find((item) => item.type === type)?.value || "00";
    return {
      date: part("year") + "-" + part("month") + "-" + part("day"),
      minutes: Number(part("hour")) * 60 + Number(part("minute")),
    };
  }

  function createRentalCalendarPicker(input) {
    if (!input || input.dataset.calendarPickerReady === "true") return null;
    const field = input.closest(".ext-field");
    if (!field) return null;
    const fieldLabel = field.querySelector("span");
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.id = "ext-end-calendar-trigger";
    trigger.className = "rental-calendar-trigger";
    trigger.setAttribute("aria-haspopup", "dialog");
    trigger.setAttribute("aria-expanded", "false");
    trigger.setAttribute("aria-label", "Wybierz nową datę i godzinę zwrotu");
    trigger.setAttribute("aria-required", "true");
    trigger.innerHTML =
      '<span class="rental-calendar-trigger-main"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"></rect><path d="M7.5 3.5v3M16.5 3.5v3M3.5 9.5h17M8 13h.01M12 13h.01M16 13h.01M8 16.5h.01M12 16.5h.01"></path></svg><span data-calendar-trigger-value>Wybierz datę i godzinę</span></span>' +
      '<svg class="rental-calendar-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"></path></svg>';
    input.required = false;
    input.removeAttribute("required");
    input.classList.add("rental-calendar-source");
    input.setAttribute("aria-hidden", "true");
    input.setAttribute("tabindex", "-1");
    input.dataset.calendarPickerReady = "true";
    input.after(trigger);

    const overlay = document.createElement("div");
    overlay.className = "rental-calendar-overlay";
    overlay.hidden = true;
    overlay.innerHTML =
      "<section class='rental-calendar-dialog' role='dialog' aria-modal='true' aria-labelledby='ext-end-calendar-title' tabindex='-1'>" +
      "<header class='rental-calendar-header'><div><div class='rental-calendar-eyebrow'>DIAGRENT / PRZEDŁUŻENIE</div><h3 id='ext-end-calendar-title'>Wybierz nowy termin zwrotu</h3><p>Wybierz dostępny dzień, a następnie godzinę zwrotu.</p></div><button type='button' class='rental-calendar-close' data-close aria-label='Zamknij kalendarz'>×</button></header>" +
      "<div class='rental-calendar-monthbar'><button type='button' class='rental-calendar-nav' data-prev aria-label='Poprzedni miesiąc'>‹</button><strong data-month></strong><button type='button' class='rental-calendar-nav' data-next aria-label='Następny miesiąc'>›</button></div>" +
      "<div class='rental-calendar-weekdays' aria-hidden='true'><span>Pn</span><span>Wt</span><span>Śr</span><span>Cz</span><span>Pt</span><span>So</span><span>Nd</span></div>" +
      "<div class='rental-calendar-days' data-days></div>" +
      "<div class='rental-calendar-time-area'><div class='rental-calendar-time-heading'><strong>Godzina zwrotu</strong></div><div class='rental-calendar-slots' data-slots><p class='rental-calendar-empty'>Najpierw wybierz dzień.</p></div></div>" +
      "<div class='rental-calendar-footer'><div class='rental-calendar-summary' data-summary>Nie wybrano terminu</div><button type='button' class='rental-calendar-confirm' data-confirm disabled>Potwierdź termin</button></div></section>";
    document.body.appendChild(overlay);

    const q = (selector) => overlay.querySelector(selector);
    const dialog = q(".rental-calendar-dialog");
    const monthEl = q("[data-month]");
    const daysEl = q("[data-days]");
    const slotsEl = q("[data-slots]");
    const summaryEl = q("[data-summary]");
    const confirmEl = q("[data-confirm]");
    const prevEl = q("[data-prev]");
    const nextEl = q("[data-next]");
    if (![dialog, monthEl, daysEl, slotsEl, summaryEl, confirmEl, prevEl, nextEl].every(Boolean)) {
      console.error("DIAGRENT extension calendar markup is incomplete.");
      overlay.remove();
      trigger.remove();
      return null;
    }
    const triggerValue = trigger.querySelector("[data-calendar-trigger-value]");
    if (!triggerValue) {
      console.error("DIAGRENT extension calendar trigger is missing its value label.");
      return null;
    }
    const dateFormatter = new Intl.DateTimeFormat("pl-PL", { day: "2-digit", month: "long", year: "numeric" });
    const pad = (value) => String(value).padStart(2, "0");
    const fromKey = (key) => {
      const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key || "");
      return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12) : null;
    };
    const timeToMinutes = (value) => {
      const [hour, minute] = String(value || "").split(":").map(Number);
      return hour * 60 + minute;
    };
    const baseParts = () => warsawParts(rental.end_at);
    const minKey = () => {
      const today = businessNow().date;
      const base = baseParts()?.date || today;
      const baseDate = fromKey(base);
      baseDate.setDate(baseDate.getDate() + 1);
      const nextDay = localKey(baseDate);
      return nextDay > today ? nextDay : today;
    };
    const configFor = (key) => {
      const date = fromKey(key);
      return date ? weeklyHours.get(date.getDay() || 7) || null : null;
    };
    const slotsFor = (key) => {
      const config = configFor(key);
      if (!weeklyHoursLoaded || !config?.is_open || blockedRentalDays.has(key)) return [];
      const from = timeToMinutes(config.opens_at);
      const until = timeToMinutes(config.closes_at);
      if (!Number.isFinite(from) || !Number.isFinite(until) || until < from) return [];
      const now = businessNow();
      const base = baseParts();
      const minimum = key === base?.date ? base.minutes : -1;
      const currentDayMinimum = key === now.date ? now.minutes : -1;
      const candidates = new Set();
      for (let minute = from; minute <= until; minute += 30) {
        if (minute <= minimum || minute <= currentDayMinimum) continue;
        candidates.add(minute);
      }
      return Array.from(candidates).sort((a, b) => a - b)
        .map((minute) => pad(Math.floor(minute / 60)) + ":" + pad(minute % 60));
    };
    const updateTrigger = () => {
      const current = parseInputParts(input.value);
      if (!current) {
        triggerValue.textContent = "Wybierz datę i godzinę";
        trigger.classList.remove("has-value");
      } else {
        const selectedDate = fromKey(current.date);
        if (!selectedDate) {
          triggerValue.textContent = "Wybierz datę i godzinę";
          trigger.classList.remove("has-value");
          return;
        }
        // Compact date keeps the complete HH:MM value visible on narrow phones.
        triggerValue.textContent = current.date.split("-").reverse().join(".") + " · " + current.time;
        trigger.classList.add("has-value");
      }
    };
    let year = new Date().getFullYear();
    let month = new Date().getMonth();
    let pickedDate = "";
    let pickedTime = "";
    let oldFocus = null;
    let oldOverflow = "";

    function render() {
      const first = new Date(year, month, 1, 12);
      const monthKey = localKey(first);
      prevEl.disabled = monthKey <= minKey().slice(0, 7) + "-01";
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
      const today = businessNow().date;
      for (let day = 1; day <= count; day++) {
        const date = new Date(year, month, day, 12);
        const key = localKey(date);
        const config = configFor(key);
        const blocked = blockedRentalDays.has(key);
        const closed = (weeklyHoursLoaded && (!config || !config.is_open)) || blocked;
        const button = document.createElement("button");
        button.type = "button";
        button.className = "rental-calendar-day";
        button.textContent = String(day);
        button.setAttribute("aria-label", dateFormatter.format(date));
        button.setAttribute("aria-pressed", String(key === pickedDate));
        if (key === today) button.classList.add("is-today");
        if (key === pickedDate) button.classList.add("is-selected");
        if (closed) button.classList.add("is-closed");
        button.disabled = !weeklyHoursLoaded || closed || key < minKey() || slotsFor(key).length === 0;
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
      if (!weeklyHoursLoaded) {
        hint = weeklyHoursError
          ? "Nie udało się pobrać harmonogramu godzin. Odśwież stronę i spróbuj ponownie."
          : "Wczytywanie godzin obsługi…";
      } else if (!pickedDate) {
        hint = "Najpierw wybierz dzień w kalendarzu.";
      } else if (!configFor(pickedDate)?.is_open) {
        hint = "W tym dniu DIAGRENT jest zamknięty.";
      }
      const times = pickedDate ? slotsFor(pickedDate) : [];
      if (hint || !times.length) {
        const message = document.createElement("p");
        message.className = "rental-calendar-empty";
        message.textContent = hint || "Brak dostępnych godzin dla wybranego dnia.";
        slotsEl.appendChild(message);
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
      const date = fromKey(pickedDate);
      const canConfirm = Boolean(date && pickedTime && slotsFor(pickedDate).includes(pickedTime));
      summaryEl.textContent = canConfirm ? dateFormatter.format(date) + " · " + pickedTime : "Wybierz dzień i godzinę";
      confirmEl.disabled = !canConfirm;
    }

    function close() {
      overlay.hidden = true;
      trigger.setAttribute("aria-expanded", "false");
      document.body.style.overflow = oldOverflow;
      if (oldFocus?.isConnected) oldFocus.focus();
    }
    function firstDefaultSlot() {
      const base = baseParts();
      if (!base) return "";
      // First preference: the next calendar day after the original return date,
      // at exactly the same local business time.
      for (let offset = 1; offset <= 45; offset++) {
        const key = addDaysToKey(base.date, offset);
        const slots = slotsFor(key);
        if (!slots.length) continue;
        const sameTime = slots.find((time) => timeToMinutes(time) === base.minutes);
        if (sameTime) return key + "T" + sameTime;
        const laterTime = slots.find((time) => timeToMinutes(time) >= base.minutes);
        return key + "T" + (laterTime || slots[0]);
      }
      return "";
    }
    function open() {
      oldFocus = document.activeElement;
      oldOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      const current = parseInputParts(input.value);
      pickedDate = current?.date || minKey();
      const parsed = fromKey(pickedDate);
      year = parsed.getFullYear();
      month = parsed.getMonth();
      pickedTime = current && slotsFor(current.date).includes(current.time) ? current.time : "";
      if (!pickedTime) pickedTime = slotsFor(pickedDate)[0] || "";
      render();
      overlay.hidden = false;
      trigger.setAttribute("aria-expanded", "true");
      dialog.focus();
    }

    trigger.addEventListener("click", open);
    overlay.addEventListener("click", (event) => { if (event.target === overlay) close(); });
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
      close();
    });
    overlay.addEventListener("keydown", (event) => { if (event.key === "Escape") close(); });
    input.addEventListener("change", updateTrigger);
    updateTrigger();
    return {
      refresh: render,
      setDefault() {
        const value = firstDefaultSlot();
        if (value) {
          input.value = value;
          updateTrigger();
        }
      },
      hasAllowedValue() {
        const current = parseInputParts(input.value);
        return Boolean(current && slotsFor(current.date).includes(current.time));
      },
    };
  }

  function updateComparison(endDate = null, newTotal = null, newDays = null) {
    if (!rental) return;
    setText("ext-before-start", dateTimeCompact(rental.start_at));
    setText("ext-before-end", dateTimeCompact(rental.end_at));
    setText("ext-before-days", dayLabel(Number(rental.rental_days)));
    setText("ext-before-total", money(rental.total_price));
    setText("ext-after-start", dateTimeCompact(rental.start_at));
    if (!endDate || !Number.isFinite(endDate.getTime())) {
      setText("ext-after-end", "Wybierz termin");
      setText("ext-after-days", "—");
      setText("ext-after-total", "—");
      return;
    }
    setText("ext-after-end", dateTimeCompact(endDate));
    setText("ext-after-days", dayLabel(newDays));
    setText("ext-after-total", money(newTotal));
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
      setText("ext-additional-price", "—");
      setText("ext-price-detail", "Nowy termin musi być późniejszy niż obecny termin zwrotu.");
      if ($("ext-submit")) $("ext-submit").disabled = true;
      updateComparison();
      return;
    }
    const extraDays = rentalDays(currentEnd, end);
    if (extraDays > 90) {
      setText("ext-additional-price", "—");
      setText("ext-price-detail", "Online możesz poprosić o przedłużenie maksymalnie o 90 dób.");
      if ($("ext-submit")) $("ext-submit").disabled = true;
      updateComparison();
      return;
    }
    const newDays = Math.max(Number(rental.rental_days), rentalBillableDays(new Date(rental.start_at), end, Number(rental.billing_grace_hours ?? 2)));
    const extensionPricing = calculateAdditionalPricing(Number(rental.rental_days), newDays);
    const extra = Math.max(0, extensionPricing.total);
    const newTotal = Math.round((Number(rental.total_price) + extra + Number.EPSILON) * 100) / 100;
    setText("ext-additional-price", money(extra));
    const couponPercent = Number(rental.coupon_discount_percent || 0);
    if (couponPercent > 0) {
      const addedRentalDays = Math.max(0, newDays - Number(rental.rental_days));
      const couponSavings = Math.round(
        extensionPricing.undiscounted * couponPercent / 100 * 100
      ) / 100;
      setText("ext-price-detail", "Szacunkowa łączna cena po przedłużeniu: " + money(newTotal) +
        ". Dzięki kodowi rabatowemu z pierwotnego zamówienia oszczędzasz " + money(couponSavings) + " na przedłużeniu.");
    } else {
      const addedRentalDays = Math.max(0, newDays - Number(rental.rental_days));
      const extensionDiscount = Math.max(0, extensionPricing.undiscounted - extra);
      setText("ext-price-detail", "Szacunkowa łączna cena po przedłużeniu: " + money(newTotal) +
        ". Oszczędzasz " + money(extensionDiscount) + " dzięki rabatowi za dłuższy najem.");
    }
    if ($("ext-submit")) $("ext-submit").disabled = pending || !requestWindowOpen() || !calendarPicker?.hasAllowedValue();
    updateComparison(end, newTotal, newDays);
  }

  async function load() {
    if (!token) {
      status("Link do przedłużenia jest nieprawidłowy lub wygasł. Skontaktuj się z DIAGRENT.", "error");
      return;
    }
    try {
      const [data] = await Promise.all([
        invoke({ action: "load", token }),
        loadWeeklyHours(),
      ]);
      rental = data.rental;
      requestDeadlineAt = data.request_deadline_at;
      requestAllowedByServer = data.can_request === true;
      const blockedFrom = businessNow().date;
      const blockedUntilDate = new Date(blockedFrom + "T12:00:00");
      blockedUntilDate.setMonth(blockedUntilDate.getMonth() + 18);
      const blockedUntil = localKey(blockedUntilDate);
      const { data: blockedRows, error: blockedError } = await getDb().rpc("get_public_rental_blocked_days", {
        p_product_id: rental.product_id,
        p_from: blockedFrom,
        p_until: blockedUntil,
        p_exclude_inquiry_id: rental.id,
      });
      if (blockedError) throw blockedError;
      blockedRentalDays = new Set((blockedRows || []).map((row) => String(row.blocked_day).slice(0, 10)));
      latestRequest = data.latest_request;
      pending = Boolean(data.pending);
      setText("ext-product", rental.product_name || "Sprzęt DIAGRENT");
      setText("ext-current-end", dateTime(rental.end_at));
      setText("ext-current-price", money(rental.total_price));
      setText("ext-current-days", dayLabel(Number(rental.rental_days)));
      $("ext-content").classList.remove("hidden");
      $("ext-status").classList.add("hidden");
      calendarPicker = createRentalCalendarPicker($("ext-end"));
      calendarPicker?.setDefault();
      if (pending) {
        $("ext-pending").classList.remove("hidden");
        $("ext-form").classList.add("hidden");
        setText("ext-pending", "Twoja prośba oczekuje na decyzję DIAGRENT. Nie wysyłaj kolejnej — otrzymasz e-mail po jej rozpatrzeniu.");
        const end = new Date(latestRequest.requested_end_at);
        updateComparison(end, Number(latestRequest.proposed_total_price), Math.max(Number(rental.rental_days), rentalBillableDays(new Date(rental.start_at), end, Number(rental.billing_grace_hours ?? 2))));
        setText("ext-additional-price", money(latestRequest.additional_price));
        setText("ext-price-detail", "Dopłata wskazana w oczekującej prośbie.");
      } else if (!requestWindowOpen()) {
        updateRequestWindow();
        showPreviousRequest();
      } else {
        $("ext-deadline").classList.add("hidden");
        $("ext-form").classList.remove("hidden");
        showPreviousRequest();
        updateEstimate();
      }
    } catch (error) {
      status(error?.message || "Nie udało się wczytać danych wynajmu. Skontaktuj się z DIAGRENT.", "error");
    }
  }

  $("ext-end").addEventListener("input", updateEstimate);
  $("ext-end").addEventListener("change", updateEstimate);
  $("ext-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!rental || pending) return;
    if (!requestWindowOpen()) {
      updateRequestWindow();
      status("Minął termin składania próśb online. Można je złożyć najpóźniej 2 godziny przed zakończeniem najmu.", "error");
      return;
    }
    const end = new Date($("ext-end").value || "");
    if (!Number.isFinite(end.getTime()) || end <= new Date(rental.end_at) || !calendarPicker?.hasAllowedValue()) {
      status("Wybierz dostępny termin późniejszy niż obecny termin zwrotu.", "error");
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
      setText("ext-pending", result.message || "Prośba została wysłana. Poczekaj na potwierdzenie DIAGRENT.");
      status("Prośba o przedłużenie została wysłana.", "success");
      $("ext-status").classList.remove("hidden");
    } catch (error) {
      status(error?.message || "Nie udało się wysłać prośby. Spróbuj ponownie.", "error");
      button.disabled = false;
      button.textContent = "Wyślij prośbę o przedłużenie";
    }
  });

  // Keep the page in sync if it remains open as the two-hour cutoff passes.
  window.setInterval(updateRequestWindow, 15_000);
  load();
})();
