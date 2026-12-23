(function () {
  'use strict';

  const db = window.diagrentSupabase;
  if (!db) {
    console.error('DIAGRENT: brak klienta Supabase dla analizy popytu.');
    return;
  }

  const $ = (id) => document.getElementById(id);
  const esc = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
  const money = (value) => Number(value || 0).toLocaleString('pl-PL', {
    style: 'currency', currency: 'PLN', maximumFractionDigits: 2
  });
  const monthNames = ['styczeń','luty','marzec','kwiecień','maj','czerwiec','lipiec','sierpień','wrzesień','październik','listopad','grudzień'];
  const monthShort = ['sty','lut','mar','kwi','maj','cze','lip','sie','wrz','paź','lis','gru'];
  const weekdays = [
    { day: 1, label: 'Poniedziałek' }, { day: 2, label: 'Wtorek' },
    { day: 3, label: 'Środa' }, { day: 4, label: 'Czwartek' },
    { day: 5, label: 'Piątek' }, { day: 6, label: 'Sobota' },
    { day: 0, label: 'Niedziela' }
  ];

  let loaded = false;
  let loading = false;
  let raw = { rentals: [], products: [], payments: [], blocks: [] };
  let validCompleted = [];
  let rejected = [];
  let acceptedForConflicts = [];
  let invalidCount = 0;

  function localDateString(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + d;
  }
  function dateFromInput(value) {
    const parts = String(value || '').split('-').map(Number);
    return parts.length === 3 && parts.every(Number.isFinite)
      ? new Date(parts[0], parts[1] - 1, parts[2]) : null;
  }
  function startOfDay(date) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
  }
  function addDays(date, amount) {
    const next = new Date(date);
    next.setDate(next.getDate() + amount);
    return next;
  }
  function dateKey(date) {
    return localDateString(date);
  }
  function monthKey(date) {
    return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0');
  }
  function monthLabel(key) {
    const parts = key.split('-').map(Number);
    return monthShort[parts[1] - 1] + ' ' + parts[0];
  }
  function daysBetweenInclusive(from, to) {
    return Math.max(0, Math.round((startOfDay(to) - startOfDay(from)) / 86400000) + 1);
  }
  function getRange() {
    const from = dateFromInput($('demand-from').value);
    const to = dateFromInput($('demand-to').value);
    if (!from || !to || from > to) throw new Error('Wybierz prawidłowy zakres dat.');
    return { from: startOfDay(from), to: startOfDay(to) };
  }
  function inRange(date, range) {
    const day = startOfDay(date);
    return day >= range.from && day <= range.to;
  }
  function formatDate(date) {
    return date.toLocaleDateString('pl-PL');
  }
  function safePercent(value) {
    return Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  }
  function setStatus(message, kind) {
    const el = $('demand-status');
    el.className = 'notice demand-status' + (kind ? ' ' + kind : '');
    el.textContent = message;
  }

  function validateHistory() {
    const now = new Date();
    validCompleted = [];
    rejected = raw.rentals.filter((r) => r.status === 'rejected');
    acceptedForConflicts = [];
    invalidCount = 0;

    for (const r of raw.rentals) {
      const start = new Date(r.start_at);
      const end = new Date(r.end_at);
      const rentalDays = Number(r.rental_days || 0);
      if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) ||
          end <= start || !Number.isFinite(rentalDays) || rentalDays <= 0) {
        invalidCount++;
        continue;
      }

      const durationDays = (end - start) / 86400000;
      if (durationDays > Math.max(45, rentalDays * 3 + 7)) {
        invalidCount++;
        continue;
      }

      if (r.status === 'completed') {
        if (end > now) {
          invalidCount++;
          continue;
        }
        validCompleted.push(r);
        acceptedForConflicts.push(r);
      } else if (r.status === 'confirmed') {
        acceptedForConflicts.push(r);
      }
    }
  }

  function paymentMap() {
    const map = new Map();
    for (const p of raw.payments) {
      if (p.record_type && p.record_type !== 'income') continue;
      const id = p.rental_inquiry_id;
      if (!id) continue;
      map.set(id, (map.get(id) || 0) + Number(p.amount_received || 0));
    }
    return map;
  }

  function initialiseControls() {
    const productSelect = $('demand-product');
    const previous = productSelect.value;
    productSelect.innerHTML = '<option value="">Wszystkie produkty</option>' +
      raw.products.map((p) => '<option value="' + esc(p.id) + '">' + esc(p.name) + '</option>').join('');
    if (previous && raw.products.some((p) => p.id === previous)) productSelect.value = previous;

    const dates = raw.rentals.map((r) => r.created_at).filter(Boolean)
      .map((v) => new Date(v)).filter((d) => Number.isFinite(d.getTime()));
    const earliest = dates.length ? new Date(Math.min.apply(null, dates.map((d) => d.getTime()))) : new Date();
    const today = new Date();
    if (!$('demand-from').value) $('demand-from').value = localDateString(startOfDay(earliest));
    if (!$('demand-to').value) $('demand-to').value = localDateString(startOfDay(today));
  }

  async function loadData(force) {
    if (loading) return;
    if (loaded && !force) {
      render();
      return;
    }
    loading = true;
    const button = $('demand-refresh');
    button.disabled = true;
    button.textContent = 'Pobieranie…';
    setStatus('Pobieranie historii wynajmów i ewidencji wpłat…', 'pending');
    try {
      const results = await Promise.all([
        db.from('rental_inquiries')
          .select('id,product_id,start_at,end_at,rental_days,status,total_price,created_at')
          .order('start_at', { ascending: true }).limit(10000),
        db.from('products').select('id,name,active').order('name', { ascending: true }),
        db.from('dn_records')
          .select('rental_inquiry_id,amount_received,record_type')
          .not('rental_inquiry_id', 'is', null).limit(10000),
        db.from('availability_blocks').select('product_id,starts_at,ends_at').limit(10000)
      ]);
      for (const result of results) {
        if (result.error) throw result.error;
      }
      raw = {
        rentals: results[0].data || [],
        products: results[1].data || [],
        payments: results[2].data || [],
        blocks: results[3].data || []
      };
      validateHistory();
      initialiseControls();
      loaded = true;
      render();
    } catch (error) {
      setStatus('Nie udało się pobrać danych: ' + (error.message || 'nieznany błąd'), 'error');
    } finally {
      loading = false;
      button.disabled = false;
      button.textContent = 'Odśwież analizę';
    }
  }

  function selectedData(range) {
    const productId = $('demand-product').value;
    const products = raw.products.filter((p) => !productId || p.id === productId);
    const completed = validCompleted.filter((r) => {
      const start = new Date(r.start_at);
      return (!productId || r.product_id === productId) && inRange(start, range);
    });
    const requests = raw.rentals.filter((r) => {
      const start = new Date(r.start_at);
      return (!productId || r.product_id === productId) &&
        Number.isFinite(start.getTime()) && inRange(start, range);
    });
    const conflicts = rejected.filter((r) => {
      if (productId && r.product_id !== productId) return false;
      const start = new Date(r.start_at);
      const end = new Date(r.end_at);
      if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) ||
          !inRange(start, range)) return false;
      return acceptedForConflicts.some((booked) => {
        if (booked.product_id !== r.product_id) return false;
        const bookedStart = new Date(booked.start_at);
        const bookedEnd = new Date(booked.end_at);
        return start < bookedEnd && end > bookedStart;
      });
    });
    return { products, completed, requests, conflicts };
  }

  function buildPaymentMap() {
    return paymentMap();
  }

  function buildUsage(products, completed, range) {
    const totalDays = daysBetweenInclusive(range.from, range.to);
    const payments = buildPaymentMap();
    const productUsage = new Map();

    for (const product of products) {
      const rented = new Set();
      const blocked = new Set();
      const productBookings = completed.filter((r) => r.product_id === product.id);
      const productBlocks = raw.blocks.filter((b) => !b.product_id || b.product_id === product.id);

      for (const booking of productBookings) {
        const first = startOfDay(new Date(booking.start_at));
        const count = Math.max(1, Number(booking.rental_days || 1));
        for (let i = 0; i < count; i++) {
          const day = addDays(first, i);
          if (inRange(day, range)) rented.add(dateKey(day));
        }
      }

      for (const block of productBlocks) {
        const start = new Date(block.starts_at);
        const end = new Date(block.ends_at);
        if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) continue;
        const first = startOfDay(start);
        const last = startOfDay(end);
        for (let day = new Date(first); day <= last; day = addDays(day, 1)) {
          if (inRange(day, range)) blocked.add(dateKey(day));
        }
      }

      const availableDays = Math.max(0, totalDays - blocked.size);
      const rentedDays = Array.from(rented).filter((key) => !blocked.has(key)).length;
      const value = productBookings.reduce((sum, r) => sum + Number(r.total_price || 0), 0);
      const paid = productBookings.reduce((sum, r) => sum + Number(payments.get(r.id) || 0), 0);
      const months = new Map();

      for (let monthStart = new Date(range.from.getFullYear(), range.from.getMonth(), 1);
           monthStart <= range.to;
           monthStart = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 1)) {
        const key = monthKey(monthStart);
        const monthEnd = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 0);
        const from = monthStart < range.from ? range.from : monthStart;
        const to = monthEnd > range.to ? range.to : monthEnd;
        const monthDays = daysBetweenInclusive(from, to);
        const monthRented = Array.from(rented).filter((day) => day >= dateKey(from) && day <= dateKey(to) && !blocked.has(day)).length;
        const monthBlocked = Array.from(blocked).filter((day) => day >= dateKey(from) && day <= dateKey(to)).length;
        const monthAvailable = Math.max(0, monthDays - monthBlocked);
        months.set(key, {
          key,
          days: monthDays,
          available: monthAvailable,
          rented: monthRented,
          idle: Math.max(0, monthAvailable - monthRented),
          utilization: monthAvailable ? monthRented / monthAvailable : 0
        });
      }

      let peakMonth = null;
      const byMonth = new Map();
      for (const booking of productBookings) {
        const key = monthKey(new Date(booking.start_at));
        byMonth.set(key, (byMonth.get(key) || 0) + 1);
      }
      for (const [key, count] of byMonth.entries()) {
        if (!peakMonth || count > peakMonth.count) peakMonth = { key, count };
      }

      const conflicts = rejected.filter((r) => {
        if (r.product_id !== product.id) return false;
        const start = new Date(r.start_at);
        const end = new Date(r.end_at);
        if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || !inRange(start, range)) return false;
        return acceptedForConflicts.some((booked) => {
          if (booked.product_id !== r.product_id) return false;
          const bookedStart = new Date(booked.start_at);
          const bookedEnd = new Date(booked.end_at);
          return start < bookedEnd && end > bookedStart;
        });
      });
      const monthRows = Array.from(months.values());
      const idleMonth = monthRows.length ? monthRows.reduce((a, b) => a.utilization <= b.utilization ? a : b) : null;

      productUsage.set(product.id, {
        product,
        bookings: productBookings.length,
        days: productBookings.reduce((sum, r) => sum + Number(r.rental_days || 0), 0),
        bookedDays: rentedDays,
        availableDays,
        utilization: availableDays ? rentedDays / availableDays : 0,
        idleDays: Math.max(0, availableDays - rentedDays),
        value,
        paid,
        peakMonth,
        idleMonth,
        conflicts: conflicts.length
      });
    }
    return productUsage;
  }

  function renderWeekdays(completed, payments) {
    const totals = new Map(weekdays.map((d) => [d.day, {
      ...d, bookings: 0, value: 0, paid: 0
    }]));
    for (const r of completed) {
      const day = new Date(r.start_at).getDay();
      const row = totals.get(day);
      row.bookings++;
      row.value += Number(r.total_price || 0);
      row.paid += Number(payments.get(r.id) || 0);
    }
    const rows = Array.from(totals.values()).sort((a, b) => b.value - a.value);
    const maximum = Math.max(1, ...rows.map((r) => r.value));
    $('demand-weekdays').innerHTML = rows.map((r) =>
      '<div class="demand-bar-row">' +
        '<div class="demand-bar-label">' + esc(r.label) + '</div>' +
        '<div class="demand-bar-track"><span style="width:' + safePercent(r.value / maximum * 100) + '%"></span></div>' +
        '<strong>' + money(r.value) + '</strong>' +
        '<small>' + r.bookings + ' wynajmów · wpłaty ' + money(r.paid) + '</small>' +
      '</div>'
    ).join('');
  }

  function renderMonthly(completed, range) {
    const buckets = [];
    for (let d = new Date(range.from.getFullYear(), range.from.getMonth(), 1);
         d <= range.to;
         d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
      buckets.push({
        key: monthKey(d), label: monthShort[d.getMonth()] + ' ' + String(d.getFullYear()).slice(-2),
        bookings: 0, value: 0
      });
    }
    const byKey = new Map(buckets.map((b) => [b.key, b]));
    for (const r of completed) {
      const bucket = byKey.get(monthKey(new Date(r.start_at)));
      if (bucket) {
        bucket.bookings++;
        bucket.value += Number(r.total_price || 0);
      }
    }
    const maximum = Math.max(1, ...buckets.map((b) => b.value));
    $('demand-monthly').innerHTML = buckets.length
      ? '<div class="demand-month-chart">' + buckets.slice(-18).map((b) =>
          '<div class="demand-month-column" title="' + esc(b.label + ': ' + b.bookings + ' wynajmów, ' + money(b.value)) + '">' +
            '<div class="demand-month-value">' + b.bookings + '</div>' +
            '<div class="demand-month-track"><span style="height:' + safePercent(b.value / maximum * 100) + '%"></span></div>' +
            '<small>' + esc(b.label) + '</small>' +
          '</div>'
        ).join('') + '</div><p class="muted demand-small">Wysokość słupka pokazuje wartość wynajmów; liczba nad nim — liczbę zakończonych zleceń.</p>'
      : '<p class="muted">Brak danych w wybranym zakresie.</p>';
  }

  function renderProductTable(usage) {
    const rows = Array.from(usage.values()).sort((a, b) => b.value - a.value);
    $('demand-product-months').innerHTML = rows.length
      ? '<table><thead><tr><th>Produkt</th><th>Wynajmy</th><th>Najpopularniejszy miesiąc</th><th>Dni wynajmu</th><th>Wartość wynajmów</th><th>Wykorzystanie</th></tr></thead><tbody>' +
        rows.map((r) =>
          '<tr><td><b>' + esc(r.product.name) + '</b></td>' +
          '<td>' + r.bookings + '</td>' +
          '<td>' + (r.peakMonth ? esc(monthNames[Number(r.peakMonth.key.split('-')[1]) - 1]) + ' (' + r.peakMonth.count + ')' : '—') + '</td>' +
          '<td>' + r.days + '</td>' +
          '<td>' + money(r.value) + '</td>' +
          '<td><b>' + (r.availableDays ? (r.utilization * 100).toFixed(1).replace('.', ',') + '%' : '—') + '</b></td></tr>'
        ).join('') + '</tbody></table>'
      : '<p class="muted">Brak zrealizowanych wynajmów dla wybranych filtrów.</p>';
  }

  function renderIdle(usage) {
    const rows = Array.from(usage.values()).sort((a, b) => b.idleDays - a.idleDays);
    $('demand-idle').innerHTML = rows.length
      ? '<div class="demand-idle-list">' + rows.map((r) => {
          const idle = r.idleMonth;
          return '<div class="demand-idle-item"><div><b>' + esc(r.product.name) + '</b>' +
            '<small>' + (r.availableDays ? r.idleDays + ' dni bez wynajmu w całym zakresie' : 'Brak dostępnych dni w zakresie') + '</small></div>' +
            '<strong>' + (idle && idle.available ? esc(monthLabel(idle.key)) + ': ' + idle.idle + '/' + idle.available + ' dni wolnych' : '—') + '</strong></div>';
        }).join('') + '</div>'
      : '<p class="muted">Brak produktów do analizy.</p>';
  }

  function renderAdvice(usage, range, completedCount) {
    const spanDays = daysBetweenInclusive(range.from, range.to);
    const rows = Array.from(usage.values()).sort((a, b) => b.utilization - a.utilization);
    $('demand-buy-advice').innerHTML = rows.length
      ? rows.map((r) => {
          let tone = 'neutral';
          let title = 'Zbieraj dane';
          let detail = 'Za mało danych, aby uzasadnić zakup kolejnego egzemplarza.';
          if (spanDays >= 90 && r.bookings >= 6 && r.utilization >= 0.45 && r.conflicts >= 2) {
            tone = 'strong';
            title = 'Silny sygnał popytu';
            detail = 'Wysokie wykorzystanie (' + (r.utilization * 100).toFixed(0) + '%) oraz ' + r.conflicts +
              ' odrzucone zapytania nachodzące na już zajęty termin. Warto przeanalizować zakup drugiego egzemplarza.';
          } else if (spanDays >= 60 && r.bookings >= 4 && (r.utilization >= 0.25 || r.conflicts >= 1)) {
            tone = 'watch';
            title = 'Obserwuj ten produkt';
            detail = 'Widać popyt, ale przed zakupem warto zebrać dłuższą historię i sprawdzić, czy kolizje terminów się powtarzają.';
          }
          if (spanDays < 90 || completedCount < 10) {
            tone = 'neutral';
            title = 'Za wcześnie na decyzję';
            detail = 'Próba obejmuje ' + completedCount + ' zakończonych wynajmów i ' + spanDays +
              ' dni. Obserwuj wykorzystanie oraz kolizje terminów przez co najmniej 3 miesiące.';
          }
          return '<div class="demand-advice-item ' + tone + '"><div><b>' + esc(r.product.name) + '</b>' +
            '<span class="demand-advice-pill">' + esc(title) + '</span></div><p>' + esc(detail) + '</p>' +
            '<small>Wykorzystanie: ' + (r.availableDays ? (r.utilization * 100).toFixed(1).replace('.', ',') + '%' : '—') +
            ' · zrealizowane wynajmy: ' + r.bookings + ' · kolizje z odrzuconymi zapytaniami: ' + r.conflicts + '</small></div>';
        }).join('')
      : '<p class="muted">Brak danych do przygotowania wskazówek.</p>';
  }

  function render() {
    let range;
    try {
      range = getRange();
    } catch (error) {
      setStatus(error.message, 'error');
      return;
    }

    const data = selectedData(range);
    const payments = buildPaymentMap();
    const totalValue = data.completed.reduce((sum, r) => sum + Number(r.total_price || 0), 0);
    const totalPaid = data.completed.reduce((sum, r) => sum + Number(payments.get(r.id) || 0), 0);
    const usage = buildUsage(data.products, data.completed, range);
    const availableDays = Array.from(usage.values()).reduce((sum, r) => sum + r.availableDays, 0);
    const rentedDays = Array.from(usage.values()).reduce((sum, r) => sum + r.bookedDays, 0);
    const utilization = availableDays ? rentedDays / availableDays * 100 : 0;
    const monthsInRange = (range.to.getFullYear() - range.from.getFullYear()) * 12 +
      range.to.getMonth() - range.from.getMonth() + 1;

    $('demand-kpis').innerHTML =
      '<div class="stat">Zakończone wynajmy<strong>' + data.completed.length + '</strong><small>status „zakończony”, po terminie zwrotu</small></div>' +
      '<div class="stat">Wartość wynajmów<strong>' + money(totalValue) + '</strong><small>wartość zamówień, nie potwierdzone wpłaty</small></div>' +
      '<div class="stat">Wpłaty w ewidencji<strong>' + money(totalPaid) + '</strong><small>powiązane wpisy przychodowe</small></div>' +
      '<div class="stat">Wykorzystanie sprzętu<strong>' + utilization.toFixed(1).replace('.', ',') + '%</strong><small>' + rentedDays + ' z ' + availableDays + ' dostępnych dni</small></div>';

    renderWeekdays(data.completed, payments);
    renderMonthly(data.completed, range);
    renderProductTable(usage);
    renderIdle(usage);
    renderAdvice(usage, range, data.completed.length);

    const seasonsReliable = monthsInRange >= 12 && data.completed.length >= 24;
    let message = 'Zakres: ' + formatDate(range.from) + ' – ' + formatDate(range.to) +
      '. Analiza obejmuje ' + data.completed.length + ' zakończonych wynajmów.';
    if (invalidCount) message += ' Pominięto ' + invalidCount + ' rekordów z niespójnymi datami lub statusem przed końcem wynajmu.';
    if (!seasonsReliable) {
      message += ' Sezonowość jest na razie orientacyjna — do wiarygodnego porównania potrzeba co najmniej 12 miesięcy i około 24 zakończonych wynajmów.';
    }
    if (data.conflicts.length) {
      message += ' Wykryto ' + data.conflicts.length + ' odrzuconych zapytań, których termin pokrywał się z innym wynajmem tego samego sprzętu; to sygnał do weryfikacji, nie automatyczny dowód utraconej sprzedaży.';
    }
    setStatus(message, seasonsReliable ? '' : 'pending');
  }

  $('demand-refresh').addEventListener('click', () => loadData(true));
  $('demand-product').addEventListener('change', render);
  $('demand-from').addEventListener('change', render);
  $('demand-to').addEventListener('change', render);
  document.querySelector('[data-tab="demand"]').addEventListener('click', () => loadData(false));
})();