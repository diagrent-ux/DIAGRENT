(() => {
  const db = window.diagrentSupabase;
  if (!db) return;
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[ch]));
  const status = (message, error = false) => {
    const el = $("product-category-status");
    if (el) { el.textContent = message; el.style.color = error ? "#b42318" : ""; }
  };
  let categories = [];
  let productCounts = new Map();

  async function loadProductsForCounts() {
    const { data, error } = await db.from("products").select("category");
    if (error) throw error;
    productCounts = new Map();
    (data || []).forEach(product => {
      const name = String(product.category || "").trim();
      if (name) productCounts.set(name, (productCounts.get(name) || 0) + 1);
    });
  }

  function renderCategorySelect(selected) {
    const select = $("product-category");
    if (!select) return;
    const previous = selected ?? select.value;
    select.innerHTML = '<option value="">— wybierz kategorię —</option>' +
      categories.map(category => '<option value="' + esc(category.name) + '">' + esc(category.name) + '</option>').join("");
    if (previous && categories.some(category => category.name === previous)) select.value = previous;
    else if (!previous && categories.length) select.value = categories[0].name;
  }

  function renderRows() {
    const body = $("product-categories-rows");
    if (!body) return;
    if (!categories.length) {
      body.innerHTML = '<tr><td colspan="4">Brak kategorii. Dodaj pierwszą powyżej.</td></tr>';
      return;
    }
    body.innerHTML = categories.map(category => {
      const count = productCounts.get(category.name) || 0;
      return '<tr><td><b>' + esc(category.name) + '</b></td><td>' + count + '</td><td>' + Number(category.sort_order || 0) + '</td><td><div class="actions">' +
        '<button class="btn small secondary" type="button" data-category-edit="' + esc(category.id) + '">Edytuj</button>' +
        '<button class="btn small danger" type="button" data-category-delete="' + esc(category.id) + '" ' + (count ? 'disabled title="Najpierw przypisz produkty do innej kategorii"' : '') + '>Usuń</button>' +
        '</div></td></tr>';
    }).join("");
    body.querySelectorAll("[data-category-edit]").forEach(button => button.addEventListener("click", () => {
      const category = categories.find(item => item.id === button.dataset.categoryEdit);
      if (!category) return;
      $("product-category-id").value = category.id;
      $("product-category-name").value = category.name;
      $("product-category-order").value = category.sort_order;
      $("product-category-save").textContent = "Zapisz zmiany";
      $("product-category-cancel").hidden = false;
      $("product-category-name").focus();
    }));
    body.querySelectorAll("[data-category-delete]").forEach(button => button.addEventListener("click", () => deleteCategory(button.dataset.categoryDelete)));
  }

  async function loadCategories(selected) {
    const body = $("product-categories-rows");
    if (body) body.innerHTML = '<tr><td colspan="4">Wczytywanie kategorii…</td></tr>';
    const [{ data, error }, productsResult] = await Promise.all([
      db.from("product_categories").select("id,name,sort_order").order("sort_order").order("name"),
      loadProductsForCounts()
    ]);
    if (error) throw error;
    categories = data || [];
    renderRows();
    renderCategorySelect(selected);
  }

  function resetForm() {
    $("product-category-form").reset();
    $("product-category-id").value = "";
    $("product-category-order").value = String((categories.at(-1)?.sort_order || 60) + 10);
    $("product-category-save").textContent = "Dodaj kategorię";
    $("product-category-cancel").hidden = true;
  }

  async function saveCategory(event) {
    event.preventDefault();
    const id = $("product-category-id").value;
    const name = $("product-category-name").value.trim().replace(/\\s+/g, " ");
    const sort_order = Number($("product-category-order").value);
    if (!name || name.length > 80 || !Number.isInteger(sort_order) || sort_order < 0) {
      status("Podaj poprawną nazwę i nieujemną kolejność.", true);
      return;
    }
    const button = $("product-category-save");
    button.disabled = true;
    try {
      const result = id
        ? await db.from("product_categories").update({ name, sort_order }).eq("id", id)
        : await db.from("product_categories").insert({ name, sort_order });
      if (result.error) throw result.error;
      resetForm();
      await loadCategories();
      status(id ? "Zaktualizowano kategorię. Przypisane produkty zachowały kategorię." : "Dodano kategorię. Jest już dostępna w formularzu produktu.");
    } catch (error) {
      status(error.message || "Nie udało się zapisać kategorii.", true);
    } finally {
      button.disabled = false;
    }
  }

  async function deleteCategory(id) {
    const category = categories.find(item => item.id === id);
    if (!category) return;
    const count = productCounts.get(category.name) || 0;
    if (count) {
      status("Nie można usunąć kategorii — jest przypisana do " + count + " produktów. Zmień najpierw ich kategorię.", true);
      return;
    }
    if (!window.confirm('Usunąć kategorię "' + category.name + '"?')) return;
    try {
      const { error } = await db.from("product_categories").delete().eq("id", id);
      if (error) throw error;
      await loadCategories();
      status("Usunięto kategorię.");
    } catch (error) {
      status(error.message || "Nie udało się usunąć kategorii.", true);
    }
  }

  $("product-category-form")?.addEventListener("submit", saveCategory);
  $("product-category-cancel")?.addEventListener("click", resetForm);
  $("product-category-reload")?.addEventListener("click", () => loadCategories().then(() => status("Lista kategorii została odświeżona.")).catch(error => status(error.message, true)));

  $("product-form")?.addEventListener("focusin", () => {
    if (!categories.length) loadCategories().catch(error => status(error.message, true));
  });
  $("new-product")?.addEventListener("click", () => renderCategorySelect());
  $("product-category")?.addEventListener("focus", () => {
    const selected = $("product-category").value;
    loadCategories(selected).catch(error => status(error.message, true));
  });

  db.auth.getSession().then(({ data }) => {
    if (data?.session) loadCategories().catch(error => status(error.message || "Nie udało się wczytać kategorii.", true));
  });
  db.auth.onAuthStateChange((event, session) => {
    if (session && event === "SIGNED_IN") loadCategories().catch(error => status(error.message, true));
  });
})();
