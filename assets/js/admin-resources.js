(() => {
  const db = window.diagrentSupabase;
  if (!db) return;

  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[ch]));
  const statusText = (message, error = false) => {
    const el = $("resource-block-status");
    if (!el) return;
    el.textContent = message;
    el.style.color = error ? "#a33b2c" : "";
  };

  let products = [];
  let blocks = [];
  let loading = false;

  function warsawParts(value) {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Warsaw",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
      hourCycle: "h23"
    }).formatToParts(new Date(value));
    const result = {};
    parts.forEach(part => { if (part.type !== "literal") result[part.type] = Number(part.value); });
    return result;
  }

  function warsawDate(value) {
    const p = warsawParts(value);
    return String(p.year).padStart(4, "0") + "-" +
      String(p.month).padStart(2, "0") + "-" +
      String(p.day).padStart(2, "0");
  }

  function todayWarsaw() {
    return warsawDate(new Date());
  }

  // Convert a Warsaw wall-clock time to UTC. The iterative conversion handles
  // both CET and CEST without relying on the administrator device timezone.
  function warsawTimeISO(dateValue, timeValue = "12:00") {
    const dateParts = String(dateValue).split("-").map(Number);
    const timeParts = String(timeValue).split(":").map(Number);
    if (dateParts.length !== 3 || dateParts.some(n => !Number.isInteger(n))) {
      throw new Error("Nieprawidłowa data.");
    }
    const wanted = Date.UTC(
      dateParts[0], dateParts[1] - 1, dateParts[2],
      timeParts[0] || 0, timeParts[1] || 0, 0
    );
    let guess = wanted;
    for (let i = 0; i < 5; i++) {
      const p = warsawParts(guess);
      const represented = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
      const next = guess + (wanted - represented);
      if (next === guess) break;
      guess = next;
    }
    return new Date(guess).toISOString();
  }

  function displayDate(value) {
    if (!value) return "—";
    const p = warsawParts(value);
    return String(p.day).padStart(2, "0") + "." +
      String(p.month).padStart(2, "0") + "." + p.year;
  }

  function getBlockState(block, today) {
    const from = warsawDate(block.starts_at);
    const until = warsawDate(block.ends_at);
    if (from <= today && until >= today) return "current";
    if (from > today) return "upcoming";
    return "past";
  }

  function stateLabel(state) {
    if (state === "current") return '<span class="pill" style="background:#fff0ed;color:#a33b2c">Niedostępny obecnie</span>';
    if (state === "upcoming") return '<span class="pill" style="background:#fff4df;color:#8a5a16">Zaplanowana blokada</span>';
    return '<span class="pill" style="background:#edf1f5;color:#687386">Zakończona</span>';
  }

  function productName(id) {
    return products.find(product => product.id === id)?.name || "Produkt usunięty";
  }

  function relevantBlocks(productId) {
    return blocks.filter(block => block.product_id === productId || block.product_id === null);
  }

  function renderSummary(today) {
    const currentlyUnavailable = new Set();
    const productsWithFutureBlocks = new Set();

    products.forEach(product => {
      relevantBlocks(product.id).forEach(block => {
        const state = getBlockState(block, today);
        if (state === "current") currentlyUnavailable.add(product.id);
        else if (state === "upcoming") productsWithFutureBlocks.add(product.id);
      });
    });

    $("resource-total").textContent = String(products.length);
    $("resource-unavailable").textContent = String(currentlyUnavailable.size);
    $("resource-upcoming").textContent = String(productsWithFutureBlocks.size);
  }

  function renderProducts(today) {
    const body = $("resource-products-table");
    if (!body) return;

    if (!products.length) {
      body.innerHTML = '<tr><td colspan="5">Brak produktów w bazie.</td></tr>';
      return;
    }

    body.innerHTML = products.map(product => {
      const relevant = relevantBlocks(product.id)
        .map(block => ({ ...block, state: getBlockState(block, today) }))
        .filter(block => block.state !== "past")
        .sort((a, b) => warsawDate(a.starts_at).localeCompare(warsawDate(b.starts_at)));
      const current = relevant.find(block => block.state === "current");
      const next = current || relevant.find(block => block.state === "upcoming");
      let status;
      if (current) status = stateLabel("current");
      else if (next) status = '<span class="pill" style="background:#fff4df;color:#8a5a16">Dostępny · późniejsza blokada</span>';
      else status = '<span class="pill" style="background:#edf7ef;color:#27633b">Dostępny</span>';

      const period = next
        ? displayDate(next.starts_at) + " – " + displayDate(next.ends_at) + '<br><small>' + esc(next.reason || "Niedostępność") + '</small>'
        : "Brak zaplanowanej niedostępności";

      return '<tr>' +
        '<td><b>' + esc(product.name) + '</b>' + (product.active ? '' : '<br><small class="muted">Produkt ukryty w katalogu</small>') + '</td>' +
        '<td>' + esc(product.serial_number || "—") + '</td>' +
        '<td>' + status + '</td>' +
        '<td>' + period + '</td>' +
        '<td><button class="btn small secondary" type="button" data-resource-select="' + esc(product.id) + '">Dodaj niedostępność</button></td>' +
        '</tr>';
    }).join("");

    body.querySelectorAll("[data-resource-select]").forEach(button => {
      button.addEventListener("click", () => {
        $("resource-block-product").value = button.dataset.resourceSelect;
        $("resource-block-from").value = today;
        $("resource-block-to").value = today;
        $("resource-block-reason").value = "Naprawa / serwis";
        $("resource-block-note").value = "";
        $("resource-block-product").scrollIntoView({ behavior: "smooth", block: "center" });
        $("resource-block-product").focus();
      });
    });
  }

  function renderBlocks(today) {
    const body = $("resource-blocks-table");
    if (!body) return;

    const sorted = [...blocks].sort((a, b) => {
      const stateRank = { current: 0, upcoming: 1, past: 2 };
      const aState = getBlockState(a, today);
      const bState = getBlockState(b, today);
      return stateRank[aState] - stateRank[bState] ||
        warsawDate(a.starts_at).localeCompare(warsawDate(b.starts_at));
    });

    if (!sorted.length) {
      body.innerHTML = '<tr><td colspan="6">Brak okresów niedostępności.</td></tr>';
      return;
    }

    body.innerHTML = sorted.map(block => {
      const state = getBlockState(block, today);
      const global = block.product_id === null;
      const name = global ? "Wszystkie produkty" : productName(block.product_id);
      const action = global
        ? '<small class="muted">Blokada globalna</small>'
        : '<button class="btn small danger" type="button" data-resource-delete="' + esc(block.id) + '">' +
          (state === "past" ? "Usuń z historii" : "Anuluj blokadę") + '</button>';

      return '<tr>' +
        '<td><b>' + esc(name) + '</b></td>' +
        '<td>' + displayDate(block.starts_at) + '</td>' +
        '<td>' + displayDate(block.ends_at) + '</td>' +
        '<td>' + esc(block.reason || "—") + '</td>' +
        '<td>' + stateLabel(state) + '</td>' +
        '<td>' + action + '</td>' +
        '</tr>';
    }).join("");

    body.querySelectorAll("[data-resource-delete]").forEach(button => {
      button.addEventListener("click", () => removeBlock(button.dataset.resourceDelete));
    });
  }

  function renderProductSelect() {
    const select = $("resource-block-product");
    if (!select) return;
    const previous = select.value;
    select.innerHTML = '<option value="">— wybierz produkt —</option>' +
      products.map(product => '<option value="' + esc(product.id) + '">' +
        esc(product.name) + (product.serial_number ? " · " + esc(product.serial_number) : "") +
        (product.active ? "" : " · ukryty") + '</option>').join("");
    if (products.some(product => product.id === previous)) select.value = previous;
  }

  function renderAll() {
    const today = todayWarsaw();
    renderSummary(today);
    renderProducts(today);
    renderBlocks(today);
    renderProductSelect();
  }

  async function loadResources() {
    if (loading) return;
    loading = true;
    const productsBody = $("resource-products-table");
    const blocksBody = $("resource-blocks-table");
    if (productsBody) productsBody.innerHTML = '<tr><td colspan="5">Wczytywanie zasobów…</td></tr>';
    if (blocksBody) blocksBody.innerHTML = '<tr><td colspan="6">Wczytywanie blokad…</td></tr>';

    try {
      const [productResult, blockResult] = await Promise.all([
        db.from("products").select("id,name,serial_number,active").order("name"),
        db.from("availability_blocks").select("id,product_id,starts_at,ends_at,reason,created_at").order("starts_at", { ascending: false })
      ]);
      if (productResult.error) throw productResult.error;
      if (blockResult.error) throw blockResult.error;
      products = productResult.data || [];
      blocks = blockResult.data || [];
      renderAll();
      statusText("Dane zasobów zostały odświeżone.");
    } catch (error) {
      const message = error?.message || "Nie udało się pobrać danych zasobów.";
      if (productsBody) productsBody.innerHTML = '<tr><td colspan="5">' + esc(message) + '</td></tr>';
      if (blocksBody) blocksBody.innerHTML = '<tr><td colspan="6">' + esc(message) + '</td></tr>';
      statusText(message, true);
    } finally {
      loading = false;
    }
  }

  async function saveBlock(event) {
    event.preventDefault();
    const productId = $("resource-block-product").value;
    const from = $("resource-block-from").value;
    const until = $("resource-block-to").value;
    const reason = $("resource-block-reason").value;
    const note = $("resource-block-note").value.trim();

    if (!productId || !from || !until) {
      statusText("Wybierz produkt oraz obie daty.", true);
      return;
    }
    if (until < from) {
      statusText("Data końcowa nie może być wcześniejsza niż początkowa.", true);
      return;
    }

    const button = $("resource-block-submit");
    button.disabled = true;
    button.textContent = "Zapisywanie…";
    statusText("Zapisywanie niedostępności…");

    try {
      // Noon in Warsaw is converted to the appropriate UTC offset; the database
      // evaluates these timestamps by Warsaw calendar date and blocks both days.
      const startsAt = warsawTimeISO(from, "12:00");
      const endsAt = warsawTimeISO(until, "12:00");
      const reasonText = reason + (note ? " — " + note : "");
      const { error } = await db.from("availability_blocks").insert({
        product_id: productId,
        starts_at: startsAt,
        ends_at: endsAt,
        reason: reasonText
      });

      if (error) {
        if (error.code === "23P01" || String(error.message || "").includes("RENTAL_CALENDAR_BLOCK_CONFLICT")) {
          throw new Error("Nie można zablokować tych dni — w wybranym okresie istnieje już wynajem lub oczekujące zgłoszenie tego produktu.");
        }
        throw error;
      }

      $("resource-block-note").value = "";
      $("resource-block-from").value = from;
      $("resource-block-to").value = until;
      await loadResources();
      if (typeof window.diagrentRefreshAvailability === "function") {
        await window.diagrentRefreshAvailability();
      }
      window.dispatchEvent(new CustomEvent("diagrent:availability-updated"));
      statusText("Produkt oznaczono jako niedostępny od " + from.split("-").reverse().join(".") +
        " do " + until.split("-").reverse().join(".") + ". Całe wskazane dni są zablokowane.");
    } catch (error) {
      statusText(error.message || "Nie udało się zapisać niedostępności.", true);
    } finally {
      button.disabled = false;
      button.textContent = "Zapisz niedostępność";
    }
  }

  async function removeBlock(id) {
    const block = blocks.find(item => item.id === id);
    if (!block) return;
    const prompt = getBlockState(block, todayWarsaw()) === "past"
      ? "Usunąć zakończony wpis z historii niedostępności?"
      : "Anulować tę blokadę? Produkt ponownie będzie mógł być wynajmowany w tym okresie.";
    if (!window.confirm(prompt)) return;

    try {
      const { error } = await db.from("availability_blocks").delete().eq("id", id).not("product_id", "is", null);
      if (error) throw error;
      await loadResources();
      if (typeof window.diagrentRefreshAvailability === "function") {
        await window.diagrentRefreshAvailability();
      }
      window.dispatchEvent(new CustomEvent("diagrent:availability-updated"));
      statusText("Usunięto blokadę niedostępności.");
    } catch (error) {
      statusText(error.message || "Nie udało się usunąć blokady.", true);
    }
  }

  function clearForm() {
    $("resource-block-form")?.reset();
    $("resource-block-from").value = todayWarsaw();
    $("resource-block-to").value = todayWarsaw();
  }

  $("resource-block-form")?.addEventListener("submit", saveBlock);
  $("resource-block-clear")?.addEventListener("click", clearForm);
  $("resource-refresh")?.addEventListener("click", loadResources);
  $("resource-block-from")?.addEventListener("change", () => {
    if (!$("resource-block-to").value || $("resource-block-to").value < $("resource-block-from").value) {
      $("resource-block-to").value = $("resource-block-from").value;
    }
  });

  document.querySelector('[data-tab="resources"]')?.addEventListener("click", loadResources);
  window.addEventListener("diagrent:availability-updated", loadResources);

  db.auth.getSession().then(({ data, error }) => {
    if (!error && data?.session) loadResources();
  });
  db.auth.onAuthStateChange((event, session) => {
    if (session && event === "SIGNED_IN") loadResources();
  });
})();
